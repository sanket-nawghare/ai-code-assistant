import assert from "node:assert/strict";
import test from "node:test";

import { showProposalDiffs } from "../dist/editor-edits.js";
import {
  EditorWorkspaceAdapter,
  editorFileVersion,
} from "../dist/editor-workspace.js";

function setup() {
  const current = {
    path: "src/a.ts",
    text: "export const a = 1;\n",
    documentVersion: 2,
    modifiedAt: "2026-11-30T00:00:00.000Z",
    dirty: true,
  };
  const buffers = new Map([[current.path, current]]);
  let applied = 0;
  const adapter = new EditorWorkspaceAdapter(
    "workspace",
    {
      kind: "delegate",
      async capabilities() {
        return { contractVersion: 1, read: true, write: false, versions: true };
      },
    },
    { list: () => [...buffers.values()], get: (path) => buffers.get(path) },
    {
      async apply(proposal) {
        applied += 1;
        const operation = proposal.operations[0];
        buffers.set(operation.resource.path, {
          ...current,
          text: operation.content,
          documentVersion: 3,
        });
        return true;
      },
    },
  );
  const proposal = {
    id: "proposal",
    digest: "digest",
    workspaceId: "workspace",
    operations: [
      {
        kind: "update",
        resource: {
          schemaVersion: 1,
          workspaceId: "workspace",
          path: current.path,
        },
        baseVersion: editorFileVersion(current),
        content: "export const a = 2;\n",
      },
    ],
  };
  return { adapter, buffers, proposal, applied: () => applied };
}

test("native review receives actual buffer content and proposed content", async () => {
  const { adapter, proposal } = setup();
  const diffs = [];
  await showProposalDiffs(adapter, proposal, {
    openDiff: async (diff) => diffs.push(diff),
  });
  assert.equal(diffs[0].before, "export const a = 1;\n");
  assert.equal(diffs[0].after, "export const a = 2;\n");
});

test("apply rechecks editor versions before the native workspace edit", async () => {
  const { adapter, buffers, proposal, applied } = setup();
  const receipt = await adapter.applyChange({ proposal });
  assert.equal(receipt.status, "applied");
  assert.equal(applied(), 1);
  assert.equal(buffers.get("src/a.ts").text, "export const a = 2;\n");

  buffers.set("src/a.ts", {
    ...buffers.get("src/a.ts"),
    text: "user changed this\n",
    documentVersion: 4,
  });
  await assert.rejects(
    () => adapter.applyChange({ proposal }),
    /changed after review/,
  );
  assert.equal(applied(), 1);
});
