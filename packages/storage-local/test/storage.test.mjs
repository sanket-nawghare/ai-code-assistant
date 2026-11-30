import assert from "node:assert/strict";
import {
  appendFile,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { SdkError } from "@ai-code-assistant/core";
import { openLocalSessionStore } from "@ai-code-assistant/storage-local";

async function collect(iterable) {
  const records = [];
  for await (const record of iterable) records.push(record);
  return records;
}

function record(sequence, data = {}) {
  return {
    schemaVersion: 1,
    sessionId: "session-1",
    sequence,
    timestamp: "2026-11-19T00:00:00.000Z",
    type: sequence === 1 ? "session.created" : "session.closed",
    data,
  };
}

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "ai-code-assistant-store-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test("persists checksummed records with restrictive permissions and redaction", async (t) => {
  const directory = await fixture(t);
  const store = await openLocalSessionStore({ directory });
  assert.deepEqual(await store.capabilities(), {
    contractVersion: 1,
    durable: true,
    supportsDelete: true,
  });
  await store.append(
    record(1, {
      workspaceId: "workspace",
      nested: { apiKey: "seeded-private-value", safe: "visible" },
    }),
  );
  await store.append(record(2));

  const names = await readdir(directory);
  const journal = names.find((name) => name.endsWith(".jsonl"));
  const serialized = await readFile(join(directory, journal), "utf8");
  assert.doesNotMatch(serialized, /seeded-private-value/);
  assert.match(serialized, /\[REDACTED\]/);
  assert.equal((await stat(directory)).mode & 0o777, 0o700);
  const records = await collect(store.read({ sessionId: "session-1" }));
  assert.equal(records[0].data.nested.apiKey, "[REDACTED]");
  assert.equal(records[0].data.nested.safe, "visible");
  assert.equal(
    (await store.delete({ sessionId: "session-1" })).deletedRecords,
    2,
  );
  assert.equal(
    (await collect(store.read({ sessionId: "session-1" }))).length,
    0,
  );
  await store.dispose();
});

test("repairs only a truncated final append and rejects checksum corruption", async (t) => {
  const directory = await fixture(t);
  const store = await openLocalSessionStore({
    directory,
    durability: "buffered",
  });
  await store.append(record(1));
  const journal = (await readdir(directory)).find((name) =>
    name.endsWith(".jsonl"),
  );
  const path = join(directory, journal);
  await appendFile(path, '{"interrupted":');
  await assert.rejects(
    async () => collect(store.read({ sessionId: "session-1" })),
    (error) => error instanceof SdkError && error.code === "STORE_CORRUPT",
  );
  assert.deepEqual(await store.reconcile({ sessionId: "session-1" }), {
    schemaVersion: 1,
    sessionId: "session-1",
    recordCount: 1,
    lastSequence: 1,
    repaired: true,
    orphaned: true,
  });

  const valid = await readFile(path, "utf8");
  await writeFile(
    path,
    valid.replace(/"checksum":"[^"]+"/, '"checksum":"wrong"'),
  );
  await assert.rejects(
    store.reconcile({ sessionId: "session-1" }),
    (error) => error instanceof SdkError && error.code === "STORE_CORRUPT",
  );
  await store.dispose();
});

test("enforces one writer per configured directory", async (t) => {
  const directory = await fixture(t);
  const first = await openLocalSessionStore({ directory });
  await assert.rejects(
    openLocalSessionStore({ directory }),
    (error) =>
      error instanceof SdkError && error.code === "INVALID_CONFIGURATION",
  );
  await first.dispose();
  const reopened = await openLocalSessionStore({ directory });
  await reopened.dispose();
});

test("reclaims a stale writer lock and reports an orphaned session", async (t) => {
  const directory = await fixture(t);
  await writeFile(join(directory, ".writer.lock"), "999999999\n", {
    mode: 0o600,
  });
  const store = await openLocalSessionStore({ directory });
  await store.append(record(1));
  assert.deepEqual(await store.reconcile({ sessionId: "session-1" }), {
    schemaVersion: 1,
    sessionId: "session-1",
    recordCount: 1,
    lastSequence: 1,
    repaired: false,
    orphaned: true,
  });
  await store.append(record(2));
  assert.equal(
    (await store.reconcile({ sessionId: "session-1" })).orphaned,
    false,
  );
  await store.dispose();
});
