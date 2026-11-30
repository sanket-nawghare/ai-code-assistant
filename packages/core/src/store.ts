import { SdkError } from "./errors.js";
import type {
  AppendReceipt,
  DeleteReceipt,
  JsonValue,
  ReconcileReceipt,
  ReconcileRequest,
  SessionRecord,
  SessionStore,
  StoreCapabilities,
  StoreDeleteRequest,
  StoreReadRequest,
} from "./types.js";

export const SESSION_RECORD_SCHEMA_VERSION = 1 as const;

function freezeJson(value: JsonValue): JsonValue {
  if (Array.isArray(value)) {
    return Object.freeze(value.map((entry) => freezeJson(entry)));
  }
  if (typeof value === "object" && value !== null) {
    return Object.freeze(
      Object.fromEntries(
        Object.entries(value).map(([key, entry]) => [key, freezeJson(entry)]),
      ),
    );
  }
  return value;
}

function snapshot(record: SessionRecord): SessionRecord {
  return Object.freeze({
    ...record,
    data: freezeJson(structuredClone(record.data)) as Readonly<
      Record<string, JsonValue>
    >,
  });
}

function requireSessionId(sessionId: string): void {
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    throw new SdkError("INVALID_INPUT", "Store sessionId must not be empty.");
  }
}

export class EphemeralSessionStore implements SessionStore {
  readonly kind = "ephemeral";
  readonly #records = new Map<string, SessionRecord[]>();
  #disposed = false;

  async capabilities(): Promise<StoreCapabilities> {
    this.#requireActive();
    return { contractVersion: 1, durable: false, supportsDelete: true };
  }

  async append(record: SessionRecord): Promise<AppendReceipt> {
    this.#requireActive();
    requireSessionId(record.sessionId);
    if (record.schemaVersion !== SESSION_RECORD_SCHEMA_VERSION) {
      throw new SdkError(
        "STORE_VERSION_UNSUPPORTED",
        "Session record schema version is unsupported.",
      );
    }
    if (!Number.isSafeInteger(record.sequence) || record.sequence < 1) {
      throw new SdkError("INVALID_INPUT", "Record sequence must be positive.");
    }
    const records = this.#records.get(record.sessionId) ?? [];
    const expectedSequence = (records.at(-1)?.sequence ?? 0) + 1;
    if (record.sequence !== expectedSequence) {
      throw new SdkError(
        "STORE_CORRUPT",
        "Session record sequence is not contiguous.",
      );
    }
    records.push(snapshot(record));
    this.#records.set(record.sessionId, records);
    return Object.freeze({
      schemaVersion: 1,
      sessionId: record.sessionId,
      sequence: record.sequence,
    });
  }

  async *read(request: StoreReadRequest): AsyncIterable<SessionRecord> {
    this.#requireActive();
    requireSessionId(request.sessionId);
    const afterSequence = request.afterSequence ?? 0;
    for (const record of this.#records.get(request.sessionId) ?? []) {
      if (record.sequence > afterSequence) yield record;
    }
  }

  async reconcile(request: ReconcileRequest): Promise<ReconcileReceipt> {
    this.#requireActive();
    requireSessionId(request.sessionId);
    const records = this.#records.get(request.sessionId) ?? [];
    return Object.freeze({
      schemaVersion: 1,
      sessionId: request.sessionId,
      recordCount: records.length,
      lastSequence: records.at(-1)?.sequence ?? 0,
      repaired: false,
      orphaned: records.length > 0 && records.at(-1)?.type !== "session.closed",
    });
  }

  async delete(request: StoreDeleteRequest): Promise<DeleteReceipt> {
    this.#requireActive();
    requireSessionId(request.sessionId);
    const deletedRecords = this.#records.get(request.sessionId)?.length ?? 0;
    this.#records.delete(request.sessionId);
    return Object.freeze({
      schemaVersion: 1,
      sessionId: request.sessionId,
      deletedRecords,
    });
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#records.clear();
  }

  #requireActive(): void {
    if (this.#disposed) {
      throw new SdkError("ADAPTER_FAILURE", "Session store is disposed.");
    }
  }
}
