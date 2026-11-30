import assert from "node:assert/strict";
import test from "node:test";

import { presentRun } from "../dist/presentation.js";

const reference = {
  schemaVersion: 1,
  resource: { schemaVersion: 1, workspaceId: "workspace", path: "src/a.ts" },
  startLine: 2,
  endLine: 3,
  origin: "lexical-search",
  version: { kind: "host-snapshot", value: "7" },
  status: "current",
};

test("presentation streams progress, references, approval, and terminal truth", async () => {
  const approvals = [];
  const events = [
    { type: "context.selected", payload: { references: [reference] } },
    { type: "message.delta", payload: { text: "answer" } },
    {
      type: "approval.requested",
      payload: {
        id: "approval",
        kind: "change.apply",
        payload: { summary: "edit" },
      },
    },
  ];
  const result = {
    schemaVersion: 1,
    status: "completed",
    summary: "answer",
    references: [reference],
    changes: [],
    commands: [],
    recoveries: [],
    warnings: [],
    usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
  };
  const statuses = [];
  let output = "";
  const shownReferences = [];
  let shownResult;
  const actual = await presentRun(
    {
      events: {
        async *[Symbol.asyncIterator]() {
          for (const event of events) yield event;
        },
      },
      result: Promise.resolve(result),
      async respondToApproval(id, decision) {
        approvals.push({ id, decision });
      },
    },
    {
      setStatus: (status) => statuses.push(status),
      append: (text) => {
        output += text;
      },
      progress() {},
      showReference: (value) => shownReferences.push(value),
      requestApproval: async () => ({ decision: "approve_once" }),
      showResult: (value) => {
        shownResult = value;
      },
    },
  );
  assert.equal(actual, result);
  assert.equal(output, "answer");
  assert.deepEqual(shownReferences, [reference]);
  assert.deepEqual(approvals, [
    { id: "approval", decision: { decision: "approve_once" } },
  ]);
  assert.deepEqual(statuses, ["running", "waiting", "running", "completed"]);
  assert.equal(shownResult, result);
});

test("presentation reports cancellation without inventing success", async () => {
  const statuses = [];
  const result = {
    status: "cancelled",
    summary: "Cancelled by user",
    references: [],
    changes: [],
    commands: [],
    recoveries: [],
    warnings: [],
    usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
  };
  await presentRun(
    {
      events: { async *[Symbol.asyncIterator]() {} },
      result: Promise.resolve(result),
      async respondToApproval() {},
    },
    {
      setStatus: (status) => statuses.push(status),
      append() {},
      progress() {},
      showReference() {},
      requestApproval: async () => ({ decision: "deny" }),
      showResult() {},
    },
  );
  assert.deepEqual(statuses, ["running", "cancelled"]);
});
