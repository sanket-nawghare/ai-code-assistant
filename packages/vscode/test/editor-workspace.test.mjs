import assert from "node:assert/strict";
import test from "node:test";

import { EditorWorkspaceAdapter } from "../dist/editor-workspace.js";

function fixture() {
  const buffers = new Map([
    [
      "src/open.ts",
      {
        path: "src/open.ts",
        text: "const value = 2;\n",
        documentVersion: 7,
        modifiedAt: "2026-11-30T00:00:00.000Z",
        dirty: true,
      },
    ],
  ]);
  const delegate = {
    kind: "disk",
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
      return { schemaVersion: 1, entries: [], truncated: false };
    },
    async search() {
      return {
        schemaVersion: 1,
        matches: [
          {
            resource: {
              schemaVersion: 1,
              workspaceId: "workspace",
              path: "src/open.ts",
            },
            line: 1,
            column: 1,
            preview: "const value = 1;",
          },
        ],
        skipped: [],
        truncated: false,
      };
    },
    async read() {
      throw new Error("disk read must not replace the open buffer");
    },
    async inspectChange() {
      throw new Error("disk inspection must not replace the open buffer");
    },
  };
  return new EditorWorkspaceAdapter("workspace", delegate, {
    list: () => [...buffers.values()],
    get: (path) => buffers.get(path),
  });
}

test("editor adapter reads and versions the current unsaved buffer", async () => {
  const adapter = fixture();
  const resource = {
    schemaVersion: 1,
    workspaceId: "workspace",
    path: "src/open.ts",
  };
  const read = await adapter.read({ resource });
  assert.deepEqual(read.lines, ["const value = 2;", ""]);
  assert.match(read.version.value, /^vscode:7:/);
  const inspected = await adapter.inspectChange({
    resource,
    operation: "update",
  });
  assert.equal(inspected.content, "const value = 2;\n");
  assert.equal(inspected.version.value, read.version.value);
});

test("editor reads clamp snippet ends at the current buffer EOF", async () => {
  const adapter = fixture();
  const resource = {
    schemaVersion: 1,
    workspaceId: "workspace",
    path: "src/open.ts",
  };
  const read = await adapter.read({ resource, startLine: 1, endLine: 16 });
  assert.equal(read.endLine, 2);
  assert.deepEqual(read.lines, ["const value = 2;", ""]);
  await assert.rejects(
    adapter.read({ resource, startLine: 3, endLine: 16 }),
    /line range is invalid/,
  );
});

test("editor adapter replaces stale disk search matches and lists new buffers", async () => {
  const adapter = fixture();
  const search = await adapter.search({ query: "value = 2" });
  assert.equal(search.matches.length, 1);
  assert.match(search.matches[0].preview, /value = 2/);
  const listed = await adapter.list();
  assert.equal(listed.entries[0].resource.path, "src/open.ts");
});
