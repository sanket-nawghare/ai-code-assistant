import assert from "node:assert/strict";
import test from "node:test";

import { createAssistant, SdkError } from "../dist/index.js";

function workspace() {
  return {
    kind: "fake-workspace",
    async capabilities() {
      return { contractVersion: 1, read: true, write: false };
    },
  };
}

function approvalProvider(expiresInMs = 1_000) {
  return {
    kind: "approval-provider",
    async capabilities() {
      return { contractVersion: 1, streaming: true };
    },
    async *stream() {
      yield {
        type: "approval.required",
        operationId: "operation-1",
        kind: "command.execute",
        payload: {
          summary: "Run a simulated check",
          effect: { executable: "node", arguments: "--test" },
        },
        expiresInMs,
      };
      yield { type: "text.delta", text: "approved" };
      yield { type: "completed" };
    },
  };
}

async function nextApproval(iterator) {
  while (true) {
    const item = await iterator.next();
    assert.equal(
      item.done,
      false,
      "approval event must arrive before terminal",
    );
    if (item.value.type === "approval.requested") return item.value.payload;
  }
}

async function remainingEvents(iterator) {
  const events = [];
  while (true) {
    const item = await iterator.next();
    if (item.done) return events;
    events.push(item.value);
  }
}

test("approval binds an immutable digest and identical duplicates are idempotent", async () => {
  const assistant = createAssistant({
    provider: approvalProvider(),
    workspace: workspace(),
  });
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const run = session.start({ input: "simulate approval" });
  const iterator = run.events[Symbol.asyncIterator]();
  const request = await nextApproval(iterator);

  assert.match(request.payloadDigest, /^[a-f0-9]{64}$/);
  assert.equal(Object.isFrozen(request), true);
  assert.equal(Object.isFrozen(request.payload.effect), true);
  const receipt = await run.respondToApproval(request.id, {
    decision: "approve_once",
  });
  const duplicate = await run.respondToApproval(request.id, {
    decision: "approve_once",
  });
  assert.equal(receipt.duplicate, false);
  assert.equal(duplicate.duplicate, true);
  await assert.rejects(
    run.respondToApproval(request.id, { decision: "deny" }),
    (error) =>
      error instanceof SdkError && error.code === "APPROVAL_ALREADY_RESOLVED",
  );

  assert.equal((await run.result).status, "completed");
  const events = await remainingEvents(iterator);
  assert.ok(events.some((event) => event.type === "approval.resolved"));
  assert.equal(events.at(-1).type, "run.completed");
  await assistant.dispose();
});

test("denial terminates the run without continuing the simulated effect", async () => {
  const assistant = createAssistant({
    provider: approvalProvider(),
    workspace: workspace(),
  });
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const run = session.start({ input: "simulate denial" });
  const iterator = run.events[Symbol.asyncIterator]();
  const request = await nextApproval(iterator);

  await run.respondToApproval(request.id, {
    decision: "deny",
    reason: "not allowed",
  });
  const result = await run.result;
  const events = await remainingEvents(iterator);

  assert.equal(result.status, "denied");
  assert.equal(result.error?.code, "APPROVAL_DENIED");
  assert.equal(
    events.some((event) => event.type === "message.delta"),
    false,
  );
  assert.equal(events.at(-1).type, "run.denied");
  await assistant.dispose();
});

test("expired and cancelled approvals fail closed", async () => {
  const expiring = createAssistant({
    provider: approvalProvider(5),
    workspace: workspace(),
  });
  const expiringSession = await expiring.createSession({
    workspaceId: "workspace",
  });
  const expiringRun = expiringSession.start({ input: "expire" });
  const expiringIterator = expiringRun.events[Symbol.asyncIterator]();
  const expiredRequest = await nextApproval(expiringIterator);
  const expiredResult = await expiringRun.result;

  assert.equal(expiredResult.status, "denied");
  assert.equal(expiredResult.error?.code, "APPROVAL_EXPIRED");
  await assert.rejects(
    expiringRun.respondToApproval(expiredRequest.id, {
      decision: "approve_once",
    }),
    (error) => error instanceof SdkError && error.code === "APPROVAL_EXPIRED",
  );
  const expiryEvents = await remainingEvents(expiringIterator);
  assert.ok(expiryEvents.some((event) => event.type === "approval.expired"));
  await expiring.dispose();

  const cancelling = createAssistant({
    provider: approvalProvider(),
    workspace: workspace(),
  });
  const cancellingSession = await cancelling.createSession({
    workspaceId: "workspace",
  });
  const cancellingRun = cancellingSession.start({ input: "cancel" });
  const cancellingIterator = cancellingRun.events[Symbol.asyncIterator]();
  const revokedRequest = await nextApproval(cancellingIterator);
  await cancellingRun.cancel("host disconnected");

  assert.equal((await cancellingRun.result).status, "cancelled");
  await assert.rejects(
    cancellingRun.respondToApproval(revokedRequest.id, {
      decision: "approve_once",
    }),
    (error) => error instanceof SdkError && error.code === "APPROVAL_INVALID",
  );
  await remainingEvents(cancellingIterator);
  await cancelling.dispose();
});

test("unknown approval responses are rejected", async () => {
  const assistant = createAssistant({
    provider: approvalProvider(),
    workspace: workspace(),
  });
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const run = session.start({ input: "unknown response" });

  await assert.rejects(
    run.respondToApproval("unknown", { decision: "approve_once" }),
    (error) => error instanceof SdkError && error.code === "APPROVAL_INVALID",
  );
  await run.cancel();
  await assistant.dispose();
});
