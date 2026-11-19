import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { openLocalWorkspace } from "@ai-code-assistant/workspace-local";

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "workspace-local-"));
  await mkdir(join(root, "src"));
  await writeFile(join(root, "src", "index.ts"), "export const value = 1;\n");
  return root;
}

test("binds a canonical root and exposes only relative resources", async () => {
  const root = await fixture();
  const workspace = await openLocalWorkspace({
    root,
    workspaceId: "test-workspace",
  });

  assert.deepEqual(await workspace.capabilities("test-workspace"), {
    contractVersion: 1,
    read: true,
    write: false,
    list: false,
    search: false,
    versions: true,
    gitStatus: false,
  });
  assert.deepEqual(workspace.resource("src/index.ts"), {
    schemaVersion: 1,
    workspaceId: "test-workspace",
    path: "src/index.ts",
  });
  assert.throws(() => workspace.resource("../outside.ts"), {
    code: "WORKSPACE_OUTSIDE_ROOT",
  });
});

test("produces content versions and rejects cross-workspace references", async () => {
  const root = await fixture();
  const workspace = await openLocalWorkspace({ root, workspaceId: "one" });
  const resource = workspace.resource("src/index.ts");
  const first = await workspace.version(resource);
  await writeFile(join(root, "src", "index.ts"), "export const value = 2;\n");
  const second = await workspace.version(resource);

  assert.match(first.value, /^[a-f0-9]{64}$/);
  assert.equal(first.byteLength, 24);
  assert.notEqual(first.value, second.value);
  await assert.rejects(workspace.version({ ...resource, workspaceId: "two" }), {
    code: "WORKSPACE_CONFLICT",
  });
});

test("rejects missing and non-directory roots", async () => {
  const root = await fixture();
  await assert.rejects(openLocalWorkspace({ root: join(root, "missing") }), {
    code: "WORKSPACE_NOT_FOUND",
  });
  await assert.rejects(
    openLocalWorkspace({ root: join(root, "src", "index.ts") }),
    {
      code: "INVALID_CONFIGURATION",
    },
  );
});
