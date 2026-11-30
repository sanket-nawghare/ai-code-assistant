import assert from "node:assert/strict";
import test from "node:test";

import {
  EditorWorkspaceAdapter,
  editorFileVersion,
} from "../dist/editor-workspace.js";

function operation(path, snapshot, content) {
  return {
    kind: "update",
    resource: { schemaVersion: 1, workspaceId: "workspace", path },
    baseVersion: editorFileVersion(snapshot),
    content,
  };
}

function adapterFor(buffers, apply) {
  return new EditorWorkspaceAdapter(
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
    { apply },
  );
}

test("dirty, closed, externally changed, and renamed buffers cannot reuse stale review", async () => {
  const original = {
    path: "src/a.ts",
    text: "one\n",
    documentVersion: 1,
    modifiedAt: "2026-11-30T00:00:00.000Z",
    dirty: true,
  };
  for (const mutate of [
    (buffers) =>
      buffers.set(original.path, {
        ...original,
        text: "external\n",
        documentVersion: 2,
      }),
    (buffers) => buffers.delete(original.path),
    (buffers) => {
      buffers.delete(original.path);
      buffers.set("src/renamed.ts", { ...original, path: "src/renamed.ts" });
    },
  ]) {
    const buffers = new Map([[original.path, original]]);
    const proposal = {
      id: "proposal",
      digest: "digest",
      operations: [operation(original.path, original, "two\n")],
    };
    mutate(buffers);
    let applied = false;
    const adapter = adapterFor(buffers, async () => {
      applied = true;
      return true;
    });
    await assert.rejects(
      () => adapter.applyChange({ proposal }),
      /changed after review/,
    );
    assert.equal(applied, false);
  }
});

test("multi-file partial editor effects are reported as partial", async () => {
  const first = {
    path: "a.ts",
    text: "a1\n",
    documentVersion: 1,
    modifiedAt: "2026-11-30T00:00:00.000Z",
    dirty: false,
  };
  const second = { ...first, path: "b.ts", text: "b1\n" };
  const buffers = new Map([
    [first.path, first],
    [second.path, second],
  ]);
  const proposal = {
    id: "proposal",
    digest: "digest",
    operations: [
      operation("a.ts", first, "a2\n"),
      operation("b.ts", second, "b2\n"),
    ],
  };
  const adapter = adapterFor(buffers, async () => {
    buffers.set("a.ts", { ...first, text: "a2\n", documentVersion: 2 });
    return false;
  });
  const receipt = await adapter.applyChange({ proposal });
  assert.equal(receipt.status, "partial");
  assert.equal(receipt.operations.length, 1);
  assert.equal(receipt.operations[0].resource.path, "a.ts");
});
