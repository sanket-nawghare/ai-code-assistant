import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  appendFile,
  chmod,
  mkdir,
  open,
  readFile,
  truncate,
  unlink,
} from "node:fs/promises";
import { join, resolve } from "node:path";

import {
  SdkError,
  type AppendReceipt,
  type DeleteReceipt,
  type JsonValue,
  type ReconcileReceipt,
  type ReconcileRequest,
  type SessionRecord,
  type SessionStore,
  type StoreCapabilities,
  type StoreDeleteRequest,
  type StoreReadRequest,
} from "@ai-code-assistant/core";

export interface LocalSessionStoreOptions {
  directory: string;
  durability?: "flush" | "buffered";
}

interface JournalEnvelope {
  storeSchemaVersion: 1;
  recordSchemaVersion: 1;
  checksum: string;
  record: SessionRecord;
}

const SENSITIVE_KEY =
  /(?:api[-_]?key|authorization|credential|password|secret|access[-_]?token|refresh[-_]?token)/i;

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stable(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function redact(value: JsonValue, key?: string): JsonValue {
  if (key !== undefined && SENSITIVE_KEY.test(key)) return "[REDACTED]";
  if (Array.isArray(value)) return value.map((entry) => redact(entry));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([entryKey, entry]) => [
        entryKey,
        redact(entry, entryKey),
      ]),
    );
  }
  return value;
}

function validateRecord(record: SessionRecord): void {
  if (record.schemaVersion !== 1)
    throw new SdkError(
      "STORE_VERSION_UNSUPPORTED",
      "Session record schema version is unsupported.",
    );
  if (
    !record.sessionId ||
    !Number.isSafeInteger(record.sequence) ||
    record.sequence < 1
  )
    throw new SdkError(
      "INVALID_INPUT",
      "Session record identity or sequence is invalid.",
    );
}

function journalName(sessionId: string): string {
  if (!sessionId)
    throw new SdkError("INVALID_INPUT", "Store sessionId must not be empty.");
  return `${createHash("sha256").update(sessionId).digest("hex")}.jsonl`;
}

function envelope(record: SessionRecord): JournalEnvelope {
  const safeRecord: SessionRecord = {
    ...structuredClone(record),
    data: redact(record.data) as Readonly<Record<string, JsonValue>>,
  };
  const body = {
    storeSchemaVersion: 1 as const,
    recordSchemaVersion: 1 as const,
    record: safeRecord,
  };
  return {
    ...body,
    checksum: createHash("sha256").update(stable(body)).digest("hex"),
  };
}

function decodeLine(line: string): SessionRecord {
  let decoded: JournalEnvelope;
  try {
    decoded = JSON.parse(line) as JournalEnvelope;
  } catch {
    throw new SdkError(
      "STORE_CORRUPT",
      "Session journal contains invalid JSON.",
    );
  }
  if (decoded.storeSchemaVersion !== 1 || decoded.recordSchemaVersion !== 1) {
    throw new SdkError(
      "STORE_VERSION_UNSUPPORTED",
      "Session journal schema version is unsupported.",
    );
  }
  const body = {
    storeSchemaVersion: decoded.storeSchemaVersion,
    recordSchemaVersion: decoded.recordSchemaVersion,
    record: decoded.record,
  };
  const expected = createHash("sha256").update(stable(body)).digest("hex");
  if (decoded.checksum !== expected)
    throw new SdkError(
      "STORE_CORRUPT",
      "Session journal checksum does not match.",
    );
  validateRecord(decoded.record);
  return decoded.record;
}

async function missingOkay(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    )
      return "";
    throw error;
  }
}

function parseJournal(content: string): readonly SessionRecord[] {
  if (content.length === 0) return [];
  if (!content.endsWith("\n"))
    throw new SdkError(
      "STORE_CORRUPT",
      "Session journal has an interrupted final append; reconcile it before reading.",
    );
  const records = content.slice(0, -1).split("\n").map(decodeLine);
  for (let index = 0; index < records.length; index += 1) {
    if (records[index]?.sequence !== index + 1)
      throw new SdkError(
        "STORE_CORRUPT",
        "Session journal sequence is not contiguous.",
      );
  }
  return records;
}

function processIsAlive(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "EPERM"
    );
  }
}

async function acquireWriterLock(lockPath: string): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(
        lockPath,
        constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
        0o600,
      );
      await handle.writeFile(`${process.pid}\n`);
      await handle.sync();
      await handle.close();
      return;
    } catch (error) {
      if (
        typeof error !== "object" ||
        error === null ||
        !("code" in error) ||
        error.code !== "EEXIST"
      )
        throw error;
      const owner = Number.parseInt(
        (await readFile(lockPath, "utf8")).trim(),
        10,
      );
      if (processIsAlive(owner))
        throw new SdkError(
          "INVALID_CONFIGURATION",
          "Session state directory already has a writer.",
        );
      await unlink(lockPath).catch((unlinkError: unknown) => {
        if (
          typeof unlinkError !== "object" ||
          unlinkError === null ||
          !("code" in unlinkError) ||
          unlinkError.code !== "ENOENT"
        )
          throw unlinkError;
      });
    }
  }
  throw new SdkError(
    "INVALID_CONFIGURATION",
    "Session state directory writer lock could not be acquired.",
  );
}

export class LocalSessionStore implements SessionStore {
  readonly kind = "local-session-store";
  readonly #directory: string;
  readonly #lockPath: string;
  readonly #durability: "flush" | "buffered";
  #disposed = false;

  private constructor(directory: string, durability: "flush" | "buffered") {
    this.#directory = directory;
    this.#lockPath = join(directory, ".writer.lock");
    this.#durability = durability;
  }

  static async open(
    options: LocalSessionStoreOptions,
  ): Promise<LocalSessionStore> {
    if (!options?.directory?.trim())
      throw new SdkError(
        "INVALID_CONFIGURATION",
        "A session state directory is required.",
      );
    const directory = resolve(options.directory);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await chmod(directory, 0o700);
    const lockPath = join(directory, ".writer.lock");
    await acquireWriterLock(lockPath);
    return new LocalSessionStore(directory, options.durability ?? "flush");
  }

  async capabilities(): Promise<StoreCapabilities> {
    this.#active();
    return { contractVersion: 1, durable: true, supportsDelete: true };
  }

  async append(record: SessionRecord): Promise<AppendReceipt> {
    this.#active();
    validateRecord(record);
    const path = join(this.#directory, journalName(record.sessionId));
    const existing = parseJournal(await missingOkay(path));
    if (record.sequence !== existing.length + 1)
      throw new SdkError(
        "STORE_CORRUPT",
        "Session journal sequence is not contiguous.",
      );
    const line = `${JSON.stringify(envelope(record))}\n`;
    if (this.#durability === "flush") {
      const handle = await open(path, "a", 0o600);
      try {
        await handle.writeFile(line);
        await handle.sync();
      } finally {
        await handle.close();
      }
    } else await appendFile(path, line, { mode: 0o600 });
    return {
      schemaVersion: 1,
      sessionId: record.sessionId,
      sequence: record.sequence,
    };
  }

  async *read(request: StoreReadRequest): AsyncIterable<SessionRecord> {
    this.#active();
    const records = parseJournal(
      await missingOkay(join(this.#directory, journalName(request.sessionId))),
    );
    for (const record of records) {
      if (record.sequence > (request.afterSequence ?? 0))
        yield structuredClone(record);
    }
  }

  async reconcile(request: ReconcileRequest): Promise<ReconcileReceipt> {
    this.#active();
    const path = join(this.#directory, journalName(request.sessionId));
    const content = await missingOkay(path);
    let repaired = false;
    let validContent = content;
    if (content.length > 0 && !content.endsWith("\n")) {
      const boundary = content.lastIndexOf("\n") + 1;
      validContent = content.slice(0, boundary);
      await truncate(path, new TextEncoder().encode(validContent).byteLength);
      repaired = true;
    }
    const records = parseJournal(validContent);
    return {
      schemaVersion: 1,
      sessionId: request.sessionId,
      recordCount: records.length,
      lastSequence: records.at(-1)?.sequence ?? 0,
      repaired,
      orphaned: records.length > 0 && records.at(-1)?.type !== "session.closed",
    };
  }

  async delete(request: StoreDeleteRequest): Promise<DeleteReceipt> {
    this.#active();
    const path = join(this.#directory, journalName(request.sessionId));
    const count = parseJournal(await missingOkay(path)).length;
    try {
      await unlink(path);
    } catch (error) {
      if (
        !(
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "ENOENT"
        )
      )
        throw error;
    }
    return {
      schemaVersion: 1,
      sessionId: request.sessionId,
      deletedRecords: count,
    };
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    try {
      await unlink(this.#lockPath);
    } catch (error) {
      if (
        !(
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "ENOENT"
        )
      )
        throw error;
    }
  }

  #active(): void {
    if (this.#disposed)
      throw new SdkError("ADAPTER_FAILURE", "Session store is disposed.");
  }
}

export async function openLocalSessionStore(
  options: LocalSessionStoreOptions,
): Promise<LocalSessionStore> {
  return LocalSessionStore.open(options);
}
