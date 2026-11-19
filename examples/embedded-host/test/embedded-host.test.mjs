import assert from "node:assert/strict";
import test from "node:test";

import { runEmbeddedExample } from "@ai-code-assistant/example-embedded-host";

test("embedded host drives public API with an asynchronous approval", async () => {
  let approvalWasAsync = false;
  const outcome = await runEmbeddedExample({
    async decideApproval(request) {
      assert.equal(request.kind, "command.execute");
      await new Promise((resolve) => setTimeout(resolve, 1));
      approvalWasAsync = true;
      return { decision: "approve_once" };
    },
  });

  assert.equal(approvalWasAsync, true);
  assert.equal(outcome.result.status, "completed");
  assert.equal(outcome.result.summary, "Embedded run approved.");
  assert.equal(outcome.approvalRequestIds.length, 1);
  assert.ok(
    outcome.events.some((event) => event.type === "approval.requested"),
  );
  assert.ok(outcome.events.some((event) => event.type === "approval.resolved"));
  assert.equal(outcome.events.at(-1).type, "run.completed");
});

test("embedded host propagates an asynchronous denial", async () => {
  const outcome = await runEmbeddedExample({
    decideApproval: async () => ({ decision: "deny", reason: "host policy" }),
  });
  assert.equal(outcome.result.status, "denied");
  assert.equal(outcome.result.error?.code, "APPROVAL_DENIED");
});
