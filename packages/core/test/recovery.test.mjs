import assert from "node:assert/strict";
import test from "node:test";

import { createAssistant } from "../dist/index.js";

const recovery = {
  schemaVersion: 1,
  id: "recovery:digest",
  proposalId: "proposal-1",
  digest: "digest",
  workspaceId: "recovery-workspace",
  completedOperations: 1,
  affectedPaths: ["src/one.ts", "src/two.ts"],
};

function provider() {
  return {
    kind: "unused-recovery-provider",
    async capabilities() {
      return { contractVersion: 1, streaming: true };
    },
    async *stream() {
      throw new Error("recovery must not invoke the model provider");
    },
  };
}

function workspace() {
  let calls = 0;
  return {
    kind: "recovery-workspace",
    get calls() {
      return calls;
    },
    async capabilities() {
      return { contractVersion: 1, read: true, write: true };
    },
    async recoverChange({ recovery: received }) {
      calls += 1;
      assert.equal(received, recovery);
      return {
        schemaVersion: 1,
        recoveryId: received.id,
        digest: received.digest,
        status: "recovered",
        operations: [],
      };
    },
  };
}

async function respond(run, decision) {
  const events = [];
  const consuming = (async () => {
    for await (const event of run.events) {
      events.push(event);
      if (event.type === "approval.requested") {
        assert.equal(event.payload.kind, "change.recover");
        assert.equal(event.payload.operationId, recovery.id);
        assert.equal(
          event.payload.payload.effect.proposalDigest,
          recovery.digest,
        );
        await run.respondToApproval(event.payload.id, { decision });
      }
    }
  })();
  const result = await run.result;
  await consuming;
  return { result, events };
}

test("requires recovery approval and never defaults to a write", async () => {
  const adapter = workspace();
  const assistant = createAssistant({
    provider: provider(),
    workspace: adapter,
  });
  const session = await assistant.createSession({
    workspaceId: recovery.workspaceId,
  });
  const denied = await respond(
    session.start({
      input: "Recover interrupted change",
      recovery: { reference: recovery },
    }),
    "deny",
  );
  assert.equal(
    denied.result.status,
    "denied",
    JSON.stringify(denied.result.error),
  );
  assert.equal(adapter.calls, 0);

  const approved = await respond(
    session.start({
      input: "Recover interrupted change",
      recovery: { reference: recovery },
    }),
    "approve_once",
  );
  assert.equal(approved.result.status, "completed");
  assert.equal(approved.result.recoveries[0].status, "recovered");
  assert.equal(adapter.calls, 1);
  assert.ok(approved.events.some((event) => event.type === "patch.recovered"));
  await assistant.dispose();
});
