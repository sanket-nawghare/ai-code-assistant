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
    list: true,
    search: true,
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

test("lists, searches, and reads line ranges within explicit bounds", async () => {
  const root = await mkdtemp(join(tmpdir(), "workspace-local-bounded-"));
  await mkdir(join(root, "src"));
  await writeFile(join(root, "src", "a.ts"), "alpha\nneedle one\nomega\n");
  await writeFile(join(root, "src", "b.ts"), "needle two\n");
  await writeFile(join(root, "binary.bin"), new Uint8Array([1, 0, 2]));
  await writeFile(join(root, "large.txt"), "x".repeat(65));
  const workspace = await openLocalWorkspace({
    root,
    workspaceId: "bounded",
    maxFileBytes: 64,
    maxEntries: 20,
    maxSearchResults: 1,
    maxReadLines: 2,
  });

  const listing = await workspace.list();
  assert.deepEqual(
    listing.entries.map((entry) => entry.resource.path),
    ["binary.bin", "large.txt", "src", "src/a.ts", "src/b.ts"],
  );
  assert.equal(
    listing.entries.find((entry) => entry.resource.path === "binary.bin")
      ?.skipReason,
    "binary",
  );
  assert.equal(
    listing.entries.find((entry) => entry.resource.path === "large.txt")
      ?.skipReason,
    "oversized",
  );

  const read = await workspace.read({
    resource: workspace.resource("src/a.ts"),
    startLine: 2,
    endLine: 3,
  });
  assert.deepEqual(read.lines, ["needle one", "omega"]);
  assert.equal(read.totalLines, 3);
  assert.match(read.version.value, /^[a-f0-9]{64}$/);

  const search = await workspace.search({ query: "NEEDLE", maxResults: 1 });
  assert.equal(search.matches.length, 1);
  assert.equal(search.matches[0].resource.path, "src/a.ts");
  assert.equal(search.matches[0].line, 2);
  assert.equal(search.truncated, true);
  assert.deepEqual(search.skipped.map((entry) => entry.reason).sort(), [
    "binary",
    "oversized",
  ]);
});

test("reports missing, oversized, binary, and invalid line-range reads", async () => {
  const root = await mkdtemp(join(tmpdir(), "workspace-local-errors-"));
  await writeFile(join(root, "large.txt"), "x".repeat(9));
  await writeFile(join(root, "binary.bin"), new Uint8Array([0, 1]));
  const workspace = await openLocalWorkspace({
    root,
    maxFileBytes: 8,
    maxReadLines: 2,
  });

  await assert.rejects(
    workspace.read({ resource: workspace.resource("missing.ts") }),
    { code: "WORKSPACE_NOT_FOUND" },
  );
  await assert.rejects(
    workspace.read({ resource: workspace.resource("large.txt") }),
    { code: "WORKSPACE_FILE_TOO_LARGE" },
  );
  await assert.rejects(
    workspace.read({ resource: workspace.resource("binary.bin") }),
    { code: "WORKSPACE_UNSUPPORTED_FILE" },
  );
  await assert.rejects(
    workspace.read({
      resource: workspace.resource("binary.bin"),
      startLine: 1,
      endLine: 3,
    }),
    { code: "INVALID_INPUT" },
  );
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
