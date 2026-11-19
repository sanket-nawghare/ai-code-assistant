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
      assert.ok(request.tools.some((tool) => tool.name === "change_propose"));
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
  assert.equal(workspace.content, original);
  await assistant.dispose();
});
