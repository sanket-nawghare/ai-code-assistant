import assert from "node:assert/strict";
import test from "node:test";

import {
  createAssistant,
  DeterministicFakeProvider,
  EphemeralSessionStore,
  SdkError,
} from "../dist/index.js";

async function collect(iterable) {
  const values = [];
  for await (const value of iterable) values.push(value);
  return values;
}

test("ephemeral store appends immutable versioned records in sequence", async () => {
  const store = new EphemeralSessionStore();
  const data = { workspaceId: "workspace", nested: { value: "original" } };
  const first = {
    schemaVersion: 1,
    sessionId: "session-1",
    sequence: 1,
    timestamp: "2026-11-17T00:00:00.000Z",
    type: "session.created",
    data,
  };
  const receipt = await store.append(first);
  data.nested.value = "changed";

  assert.deepEqual(receipt, {
    schemaVersion: 1,
    sessionId: "session-1",
    sequence: 1,
  });
  const records = await collect(store.read({ sessionId: "session-1" }));
  assert.equal(records[0].data.nested.value, "original");
  assert.equal(Object.isFrozen(records[0]), true);
  assert.equal(Object.isFrozen(records[0].data.nested), true);

  await assert.rejects(
    store.append({ ...first, sequence: 3 }),
    (error) => error instanceof SdkError && error.code === "STORE_CORRUPT",
  );
  await store.append({
    ...first,
    sequence: 2,
    type: "session.closed",
    data: {},
  });
  assert.equal(
    (await collect(store.read({ sessionId: "session-1", afterSequence: 1 })))
      .length,
    1,
  );
  assert.deepEqual(await store.reconcile({ sessionId: "session-1" }), {
    schemaVersion: 1,
    sessionId: "session-1",
    recordCount: 2,
    lastSequence: 2,
    repaired: false,
    orphaned: false,
  });
  assert.equal(
    (await store.delete({ sessionId: "session-1" })).deletedRecords,
    2,
  );
  await store.dispose();
  await assert.rejects(
    store.capabilities(),
    (error) => error instanceof SdkError && error.code === "ADAPTER_FAILURE",
  );
});

test("assistant uses an ephemeral store by default for lifecycle history", async () => {
  const provider = new DeterministicFakeProvider({
    type: "success",
    chunks: [],
  });
  const workspace = {
    kind: "fake-workspace",
    async capabilities() {
      return { contractVersion: 1, read: true, write: false };
    },
  };
  const assistant = createAssistant({ provider, workspace });
  const session = await assistant.createSession({ workspaceId: "workspace" });

  const created = await collect(session.history());
  assert.deepEqual(
    created.map((record) => record.type),
    ["session.created"],
  );
  await session.close();
  const closed = await collect(session.history());
  assert.deepEqual(
    closed.map((record) => record.type),
    ["session.created", "session.closed"],
  );
  await assistant.dispose();
});
