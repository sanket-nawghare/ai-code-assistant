import assert from "node:assert/strict";
import test from "node:test";

import {
  createAssistant,
  DeterministicFakeProvider,
} from "../../core/dist/index.js";
import { EditorWorkspaceAdapter } from "../dist/editor-workspace.js";
import { presentRun } from "../dist/presentation.js";
import { RunLifecycle } from "../dist/run-lifecycle.js";

function workspace() {
  return {
    kind: "acceptance-workspace",
    async capabilities() {
      return { contractVersion: 1, read: true, write: false };
    },
  };
}

function approvalProvider() {
  return {
    kind: "acceptance-approval-provider",
    async capabilities() {
      return { contractVersion: 1, streaming: true };
    },
    async *stream() {
      yield {
        type: "approval.required",
        operationId: "operation-1",
        kind: "command.execute",
        payload: {
          summary: "Run validation",
          effect: { executable: "node", arguments: "--test" },
        },
        expiresInMs: 1_000,
      };
      yield { type: "text.delta", text: "must not run" };
      yield { type: "completed" };
    },
  };
}

function view({ decision = "deny" } = {}) {
  const statuses = [];
  let shown;
  return {
    statuses,
    get result() {
      return shown;
    },
    setStatus: (status) => statuses.push(status),
    append() {},
    progress() {},
    showReference() {},
    requestApproval: async () => ({ decision }),
    showResult: (result) => {
      shown = result;
    },
  };
}

test("extension presentation denies an SDK effect and reports terminal truth", async () => {
  const assistant = createAssistant({
    provider: approvalProvider(),
    workspace: workspace(),
  });
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const editorView = view();
  const result = await presentRun(
    session.start({ input: "validate" }),
    editorView,
  );
  assert.equal(result.status, "denied");
  assert.equal(editorView.result, result);
  assert.deepEqual(editorView.statuses, [
    "running",
    "waiting",
    "running",
    "failed",
  ]);
  await assistant.dispose();
});

test("extension cancellation and provider failure preserve SDK outcomes", async () => {
  const slow = createAssistant({
    provider: new DeterministicFakeProvider({
      type: "slow",
      chunks: ["late"],
      delayMs: 1_000,
    }),
    workspace: workspace(),
  });
  const slowSession = await slow.createSession({ workspaceId: "workspace" });
  const cancelledRun = slowSession.start({ input: "wait" });
  const cancellation = presentRun(cancelledRun, view());
  await cancelledRun.cancel("cancelled in editor");
  assert.equal((await cancellation).status, "cancelled");
  await slow.dispose();

  const failed = createAssistant({
    provider: new DeterministicFakeProvider({
      type: "failure",
      error: {
        code: "PROVIDER_UNAVAILABLE",
        message: "Synthetic provider outage.",
        retryable: true,
      },
    }),
    workspace: workspace(),
  });
  const failedSession = await failed.createSession({
    workspaceId: "workspace",
  });
  const failedResult = await presentRun(
    failedSession.start({ input: "fail" }),
    view(),
  );
  assert.equal(failedResult.status, "failed");
  assert.equal(failedResult.error.code, "PROVIDER_UNAVAILABLE");
  await failed.dispose();
});

test("stale editor buffers fail closed before applying", async () => {
  const original = {
    path: "src/a.ts",
    text: "one\n",
    documentVersion: 1,
    modifiedAt: "2026-11-30T00:00:00.000Z",
    dirty: true,
  };
  const buffers = new Map([[original.path, original]]);
  const adapter = new EditorWorkspaceAdapter(
    "workspace",
    {
      kind: "disk",
      async capabilities() {
        return { contractVersion: 1, read: true, write: false, versions: true };
      },
      async inspectChange({ resource }) {
        return { schemaVersion: 1, resource, exists: false };
      },
    },
    { list: () => [...buffers.values()], get: (path) => buffers.get(path) },
    { apply: async () => assert.fail("stale proposal was applied") },
  );
  const inspected = await adapter.inspectChange({
    resource: {
      schemaVersion: 1,
      workspaceId: "workspace",
      path: original.path,
    },
  });
  buffers.set(original.path, {
    ...original,
    text: "changed\n",
    documentVersion: 2,
  });
  await assert.rejects(
    adapter.applyChange({
      proposal: {
        id: "proposal",
        digest: "digest",
        operations: [
          {
            kind: "update",
            resource: inspected.resource,
            baseVersion: inspected.version,
            content: "two\n",
          },
        ],
      },
    }),
    /changed after review/,
  );
});

test("extension reload cancels the old run and starts with clean state", async () => {
  const reasons = [];
  const firstActivation = new RunLifecycle();
  firstActivation.begin(async (reason) => reasons.push(reason));
  await firstActivation.dispose();
  assert.deepEqual(reasons, ["VS Code extension host unloaded"]);

  const secondActivation = new RunLifecycle();
  assert.equal(secondActivation.active, false);
  const release = secondActivation.begin(async () => {});
  assert.equal(secondActivation.active, true);
  release();
  assert.equal(secondActivation.active, false);
  await secondActivation.dispose();
});
