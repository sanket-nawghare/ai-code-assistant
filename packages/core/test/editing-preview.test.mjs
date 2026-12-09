import assert from "node:assert/strict";
import test from "node:test";

import { createAssistant } from "../dist/index.js";

const resource = {
  schemaVersion: 1,
  workspaceId: "editor-workspace",
  path: "src/value.ts",
};
const original = "export const value = 1;\n";
const version = {
  schemaVersion: 1,
  algorithm: "sha256",
  value: "editor-unsaved-version",
  byteLength: original.length,
  modifiedAt: "2026-11-19T00:00:00.000Z",
};

function editorWorkspace() {
  const content = original;
  return {
    kind: "editor-workspace",
    get content() {
      return content;
    },
    async capabilities() {
      return {
        contractVersion: 1,
        read: true,
        write: false,
        list: true,
        search: true,
        versions: true,
      };
    },
    async list() {
      return {
        schemaVersion: 1,
        entries: [{ resource, kind: "file", eligible: true }],
        truncated: false,
      };
    },
    async search() {
      return { schemaVersion: 1, matches: [], skipped: [], truncated: false };
    },
    async read() {
      return {
        schemaVersion: 1,
        resource,
        version,
        startLine: 1,
        endLine: 1,
        totalLines: 1,
        lines: [content.trimEnd()],
      };
    },
    async inspectChange() {
      return { schemaVersion: 1, resource, exists: true, version, content };
    },
  };
}

class EditingProvider {
  kind = "editing-provider";
  calls = 0;

  async capabilities() {
    return { contractVersion: 1, streaming: true, toolCalls: true };
  }

  async *stream(request) {
    this.calls += 1;
    if (this.calls === 1) {
      const changeTool = request.tools.find(
        (tool) => tool.name === "change_propose",
      );
      assert.ok(changeTool);
      assert.match(changeTool.description, /complete replacement file/i);
      assert.match(
        changeTool.parameters.properties.operations.items.properties.content
          .description,
        /complete desired file contents/i,
      );
      assert.match(request.input, /read every line of the target file/i);
      assert.match(request.input, /include the complete desired file/i);
      yield {
        type: "tool.call",
        id: "change-1",
        name: "change_propose",
        arguments: {
          rationale: "Increment the exported value",
          operations: [
            {
              kind: "update",
              path: resource.path,
              content: "export const value = 2;\n",
            },
          ],
        },
      };
    } else {
      yield { type: "text.delta", text: "The reviewed preview is ready." };
    }
    yield { type: "completed" };
  }
}

test("previews an editor-like change behind approval without writing", async () => {
  const workspace = editorWorkspace();
  const assistant = createAssistant({
    provider: new EditingProvider(),
    workspace,
  });
  const session = await assistant.createSession({
    workspaceId: resource.workspaceId,
  });
  const run = session.start({
    input: "Increment the value",
    context: {
      hints: [
        {
          resource,
          origin: "open-document",
          snapshot: { text: original, version: "editor-unsaved-version" },
        },
      ],
    },
    editing: { mode: "preview" },
  });
  const events = [];
  const consuming = (async () => {
    for await (const event of run.events) {
      events.push(event);
      if (event.type === "approval.requested") {
        assert.equal(event.payload.kind, "change.apply");
        await run.respondToApproval(event.payload.id, {
          decision: "approve_once",
        });
      }
    }
  })();
  const result = await run.result;
  await consuming;

  const proposed = events.find((event) => event.type === "patch.proposed");
  assert.ok(proposed);
  assert.match(
    proposed.payload.proposal.diffs[0].unified,
    /-export const value = 1/,
  );
  assert.match(
    proposed.payload.proposal.diffs[0].unified,
    /\+export const value = 2/,
  );
  assert.equal(
    proposed.payload.proposal.operations[0].baseVersion.value,
    version.value,
  );
  assert.equal(result.status, "completed");
  assert.equal(result.changes[0].status, "proposed");
  assert.equal(result.changes[0].validation.status, "not-run");
  assert.match(result.changes[0].validation.reason, /No approved validation/);
  assert.match(result.warnings[0], /validation was not run/);
  assert.equal(workspace.content, original);
  await assistant.dispose();
});

test("binds approval to the exact proposal and denial prevents continuation", async () => {
  const workspace = editorWorkspace();
  const assistant = createAssistant({
    provider: new EditingProvider(),
    workspace,
  });
  const session = await assistant.createSession({
    workspaceId: resource.workspaceId,
  });
  const run = session.start({
    input: "Increment the value",
    context: {},
    editing: { mode: "preview" },
  });
  const iterator = run.events[Symbol.asyncIterator]();
  let proposal;
  let approval;
  while (!approval) {
    const item = await iterator.next();
    assert.equal(item.done, false);
    if (item.value.type === "patch.proposed") {
      proposal = item.value.payload.proposal;
    }
    if (item.value.type === "approval.requested") {
      approval = item.value.payload;
    }
  }
  assert.equal(approval.runId, run.id);
  assert.equal(approval.operationId, proposal.id);
  assert.equal(approval.payload.effect.proposalDigest, proposal.digest);
  assert.equal(approval.payload.effect.workspaceId, resource.workspaceId);
  assert.deepEqual(JSON.parse(approval.payload.effect.paths), [resource.path]);
  assert.deepEqual(JSON.parse(approval.payload.effect.baseVersions), [
    { path: resource.path, version: version.value },
  ]);
  await run.respondToApproval(approval.id, {
    decision: "deny",
    reason: "review rejected",
  });
  const result = await run.result;
  for await (const _event of { [Symbol.asyncIterator]: () => iterator }) {
    // Drain the bounded stream after the terminal result.
  }
  assert.equal(result.status, "denied");
  assert.equal(result.changes[0].status, "denied");
  assert.equal(result.error.code, "APPROVAL_DENIED");
  assert.equal(workspace.content, original);
  await assistant.dispose();
});

test("applies exactly the approved proposal and returns its receipt", async () => {
  const workspace = editorWorkspace();
  workspace.capabilities = async () => ({
    contractVersion: 1,
    read: true,
    write: true,
    list: true,
    search: true,
    versions: true,
  });
  let appliedProposal;
  workspace.applyChange = async ({ proposal }) => {
    appliedProposal = proposal;
    return {
      schemaVersion: 1,
      proposalId: proposal.id,
      digest: proposal.digest,
      status: "applied",
      operations: [
        {
          schemaVersion: 1,
          kind: "update",
          resource,
          status: "applied",
          beforeVersion: version,
          afterVersion: { ...version, value: "applied-version" },
        },
      ],
    };
  };
  const assistant = createAssistant({
    provider: new EditingProvider(),
    workspace,
  });
  const session = await assistant.createSession({
    workspaceId: resource.workspaceId,
  });
  const run = session.start({
    input: "Increment the value",
    context: {},
    editing: { mode: "apply" },
  });
  const events = [];
  const consuming = (async () => {
    for await (const event of run.events) {
      events.push(event);
      if (event.type === "approval.requested")
        await run.respondToApproval(event.payload.id, {
          decision: "approve_once",
        });
    }
  })();
  const result = await run.result;
  await consuming;

  assert.equal(result.status, "completed");
  assert.equal(result.changes[0].status, "applied");
  assert.equal(result.changes[0].validation.status, "not-run");
  assert.equal(result.changes[0].receipt.digest, appliedProposal.digest);
  assert.equal(result.changes[0].proposal, appliedProposal);
  assert.ok(events.some((event) => event.type === "patch.applied"));
  await assistant.dispose();
});
