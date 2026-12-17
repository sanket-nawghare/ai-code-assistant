import assert from "node:assert/strict";
import { execFile as execFileCallback } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import {
  buildChangeProposal,
  validateChangeOperations,
} from "@ai-code-assistant/core";
import { openLocalWorkspace } from "@ai-code-assistant/workspace-local";

const execFile = promisify(execFileCallback);

async function git(root, args) {
  await execFile("git", args, {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
    },
  });
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "workspace-local-"));
  await mkdir(join(root, "src"));
  await writeFile(join(root, "src", "index.ts"), "export const value = 1;\n");
  return root;
}

async function proposal(workspace, operations) {
  return buildChangeProposal(
    await validateChangeOperations({
      workspace,
      workspaceId: workspace.workspaceId,
      proposal: { rationale: "Apply fixture change", operations },
    }),
  );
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
    write: true,
    list: true,
    search: true,
    versions: true,
    gitStatus: true,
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

test("enforces hard, explicit, hierarchical ignore, and nested-workspace exclusions", async () => {
  const root = await mkdtemp(join(tmpdir(), "workspace-local-policy-"));
  await mkdir(join(root, "node_modules"));
  await mkdir(join(root, "private"));
  await mkdir(join(root, "src"));
  await mkdir(join(root, "src", "generated"));
  await mkdir(join(root, "nested"));
  await mkdir(join(root, "nested", ".git"));
  await writeFile(join(root, ".env"), "SEEDED_SECRET=never-read\n");
  await writeFile(join(root, "node_modules", "package.js"), "secret package\n");
  await writeFile(join(root, "private", "note.txt"), "private value\n");
  await writeFile(join(root, "ignored.log"), "ignored root\n");
  await writeFile(join(root, "keep.log"), "visible value\n");
  await writeFile(join(root, "src", ".gitignore"), "generated/\n");
  await writeFile(
    join(root, "src", "generated", "output.ts"),
    "hidden output\n",
  );
  await writeFile(join(root, "src", "visible.ts"), "visible source\n");
  await writeFile(join(root, "nested", "source.ts"), "nested source\n");
  await writeFile(join(root, ".gitignore"), "*.log\n!keep.log\n");
  const workspace = await openLocalWorkspace({
    root,
    exclude: ["private/**"],
  });

  const listing = await workspace.list();
  const byPath = new Map(
    listing.entries.map((entry) => [entry.resource.path, entry]),
  );
  assert.equal(byPath.get(".env")?.skipReason, "hard-exclusion");
  assert.equal(byPath.get("node_modules")?.skipReason, "hard-exclusion");
  assert.equal(byPath.has("node_modules/package.js"), false);
  assert.equal(byPath.get("private")?.skipReason, undefined);
  assert.equal(
    byPath.get("private/note.txt")?.skipReason,
    "explicit-exclusion",
  );
  assert.equal(byPath.get("ignored.log")?.skipReason, "ignored");
  assert.equal(byPath.get("keep.log")?.eligible, true);
  assert.equal(byPath.get("src/generated")?.skipReason, "ignored");
  assert.equal(byPath.has("src/generated/output.ts"), false);
  assert.equal(byPath.get("nested")?.skipReason, "nested-workspace");
  assert.equal(byPath.has("nested/source.ts"), false);

  await assert.rejects(
    workspace.read({ resource: workspace.resource(".env") }),
    { code: "WORKSPACE_EXCLUDED" },
  );
  const search = await workspace.search({ query: "SEEDED_SECRET" });
  assert.equal(search.matches.length, 0);
});

test("rechecks symlink containment on every access", async () => {
  const root = await mkdtemp(join(tmpdir(), "workspace-local-links-"));
  const outside = await mkdtemp(join(tmpdir(), "workspace-local-outside-"));
  await writeFile(join(root, "inside.ts"), "inside\n");
  await writeFile(join(outside, "outside.ts"), "outside secret\n");
  await symlink(join(root, "inside.ts"), join(root, "link.ts"));
  const workspace = await openLocalWorkspace({ root });

  const first = await workspace.read({
    resource: workspace.resource("link.ts"),
  });
  assert.deepEqual(first.lines, ["inside"]);
  await unlink(join(root, "link.ts"));
  await symlink(join(outside, "outside.ts"), join(root, "link.ts"));
  await assert.rejects(
    workspace.read({ resource: workspace.resource("link.ts") }),
    { code: "WORKSPACE_OUTSIDE_ROOT" },
  );
  assert.throws(() => workspace.resource("/etc/passwd"), {
    code: "WORKSPACE_OUTSIDE_ROOT",
  });
  assert.throws(() => workspace.resource("src/../inside.ts"), {
    code: "WORKSPACE_OUTSIDE_ROOT",
  });
});

test("captures modified and untracked Git state without exposing excluded paths", async () => {
  const root = await mkdtemp(join(tmpdir(), "workspace-local-git-"));
  await git(root, ["init", "--quiet"]);
  await writeFile(join(root, "tracked.ts"), "export const value = 1;\n");
  await git(root, ["add", "tracked.ts"]);
  await git(root, [
    "-c",
    "user.name=Workspace Test",
    "-c",
    "user.email=workspace@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "fixture",
  ]);
  await writeFile(join(root, "tracked.ts"), "export const value = 2;\n");
  await writeFile(join(root, "untracked.ts"), "export const newValue = 1;\n");
  await writeFile(join(root, ".env"), "SEEDED_SECRET=never-report\n");

  const workspace = await openLocalWorkspace({ root });
  const state = await workspace.gitState();

  assert.equal(state.available, true);
  assert.equal(state.dirty, true);
  assert.match(state.head, /^[a-f0-9]{40}$/);
  assert.ok(state.branch);
  assert.deepEqual(
    state.entries.map((entry) => [entry.resource.path, entry.state]),
    [
      ["tracked.ts", "modified"],
      ["untracked.ts", "untracked"],
    ],
  );
  assert.equal(state.excludedEntries, 1);
  assert.doesNotMatch(JSON.stringify(state), /SEEDED_SECRET|never-report/);
  assert.equal(
    await readFile(join(root, "tracked.ts"), "utf8"),
    "export const value = 2;\n",
  );
});

test("keeps non-Git folders useful and does not inherit a parent worktree", async () => {
  const ordinary = await mkdtemp(join(tmpdir(), "workspace-local-nongit-"));
  await writeFile(join(ordinary, "file.ts"), "ordinary\n");
  const nonGit = await openLocalWorkspace({ root: ordinary });
  assert.deepEqual(await nonGit.gitState(), {
    schemaVersion: 1,
    available: false,
    dirty: false,
    entries: [],
    excludedEntries: 0,
    unavailableReason: "not-a-git-worktree",
  });
  assert.deepEqual(
    (await nonGit.read({ resource: nonGit.resource("file.ts") })).lines,
    ["ordinary"],
  );

  const parent = await mkdtemp(join(tmpdir(), "workspace-local-parent-git-"));
  await git(parent, ["init", "--quiet"]);
  await mkdir(join(parent, "child"));
  await writeFile(join(parent, "child", "file.ts"), "child\n");
  const child = await openLocalWorkspace({ root: join(parent, "child") });
  assert.equal(
    (await child.gitState()).unavailableReason,
    "workspace-root-not-git-toplevel",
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

test("inspects existing and absent change targets while enforcing policy", async () => {
  const root = await fixture();
  await writeFile(join(root, ".env"), "SEEDED_SECRET=blocked\n");
  await writeFile(join(root, "binary.bin"), new Uint8Array([1, 0, 2]));
  const workspace = await openLocalWorkspace({
    root,
    workspaceId: "changes",
  });
  const existing = await workspace.inspectChange({
    resource: workspace.resource("src/index.ts"),
  });
  assert.equal(existing.exists, true);
  assert.equal(existing.content, "export const value = 1;\n");
  assert.match(existing.version.value, /^[a-f0-9]{64}$/);
  assert.deepEqual(
    await workspace.inspectChange({
      resource: workspace.resource("src/new.ts"),
    }),
    {
      schemaVersion: 1,
      resource: workspace.resource("src/new.ts"),
      exists: false,
    },
  );
  await assert.rejects(
    workspace.inspectChange({ resource: workspace.resource(".env") }),
    { code: "WORKSPACE_EXCLUDED" },
  );
  await assert.rejects(
    workspace.inspectChange({ resource: workspace.resource("binary.bin") }),
    { code: "WORKSPACE_UNSUPPORTED_FILE" },
  );
});

test("preflights every operation under a workspace write guard", async () => {
  const root = await fixture();
  await writeFile(join(root, "src", "second.ts"), "export const second = 1;\n");
  const workspace = await openLocalWorkspace({ root, workspaceId: "apply" });
  const change = await proposal(workspace, [
    {
      kind: "update",
      path: "src/index.ts",
      content: "export const value = 2;\n",
    },
    {
      kind: "update",
      path: "src/second.ts",
      content: "export const second = 2;\n",
    },
  ]);
  await writeFile(join(root, "src", "second.ts"), "user changed second\n");

  await assert.rejects(workspace.applyChange({ proposal: change }), (error) => {
    assert.equal(error.code, "CHANGE_CONFLICT");
    assert.equal(error.details.path, "src/second.ts");
    assert.equal(error.details.expectedVersion.length, 64);
    assert.equal(error.details.actualVersion.length, 64);
    return true;
  });
  assert.equal(
    await readFile(join(root, "src", "index.ts"), "utf8"),
    "export const value = 1;\n",
  );

  const guarded = await proposal(workspace, [
    {
      kind: "update",
      path: "src/index.ts",
      content: "export const value = 3;\n",
    },
  ]);
  const originalInspect = workspace.inspectChange.bind(workspace);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let blocked = true;
  workspace.inspectChange = async (...args) => {
    if (blocked) await gate;
    return originalInspect(...args);
  };
  const applying = workspace.applyChange({ proposal: guarded });
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(workspace.applyChange({ proposal: guarded }), {
    code: "WORKSPACE_CONFLICT",
  });
  blocked = false;
  release();
  await applying;
});

test("stages create, update, and delete operations with exact receipts and a journal", async () => {
  const root = await fixture();
  await writeFile(join(root, "src", "delete.ts"), "remove me\n");
  const workspace = await openLocalWorkspace({
    root,
    workspaceId: "journaled-apply",
  });
  const change = await proposal(workspace, [
    { kind: "create", path: "src/new.ts", content: "created\n" },
    {
      kind: "update",
      path: "src/index.ts",
      content: "export const value = 2;\n",
    },
    { kind: "delete", path: "src/delete.ts" },
  ]);

  const receipt = await workspace.applyChange({ proposal: change });
  assert.equal(receipt.status, "applied");
  assert.equal(receipt.proposalId, change.id);
  assert.equal(receipt.digest, change.digest);
  assert.deepEqual(
    receipt.operations.map((operation) => operation.kind),
    ["create", "update", "delete"],
  );
  assert.equal(receipt.operations[0].beforeVersion, undefined);
  assert.match(receipt.operations[0].afterVersion.value, /^[a-f0-9]{64}$/);
  assert.match(receipt.operations[1].beforeVersion.value, /^[a-f0-9]{64}$/);
  assert.match(receipt.operations[1].afterVersion.value, /^[a-f0-9]{64}$/);
  assert.match(receipt.operations[2].beforeVersion.value, /^[a-f0-9]{64}$/);
  assert.equal(receipt.operations[2].afterVersion, undefined);
  assert.equal(
    await readFile(join(root, "src", "new.ts"), "utf8"),
    "created\n",
  );
  assert.equal(
    await readFile(join(root, "src", "index.ts"), "utf8"),
    "export const value = 2;\n",
  );
  await assert.rejects(readFile(join(root, "src", "delete.ts"), "utf8"), {
    code: "ENOENT",
  });

  const journalDirectory = join(root, ".ai-code-assistant", "change-journal");
  assert.equal((await stat(journalDirectory)).mode & 0o777, 0o700);
  const journalFiles = await readdir(journalDirectory);
  assert.deepEqual(journalFiles, [`${change.digest}.json`]);
  const journalPath = join(journalDirectory, journalFiles[0]);
  assert.equal((await stat(journalPath)).mode & 0o777, 0o600);
  const journal = JSON.parse(await readFile(journalPath, "utf8"));
  assert.equal(journal.status, "applied");
  assert.equal(journal.completed, 3);
  assert.deepEqual(
    journal.operations.map((operation) => operation.path),
    ["src/new.ts", "src/index.ts", "src/delete.ts"],
  );
  assert.equal(
    (await workspace.list()).entries.some(
      (entry) =>
        entry.eligible && entry.resource.path.startsWith(".ai-code-assistant"),
    ),
    false,
  );
});

test("preserves unrelated dirty and untracked files and reports target conflicts", async () => {
  const root = await fixture();
  await writeFile(join(root, "dirty.txt"), "user dirty content\n");
  await writeFile(join(root, "untracked.txt"), "user untracked content\n");
  await writeFile(join(root, "src", "delete.ts"), "delete base\n");
  const workspace = await openLocalWorkspace({
    root,
    workspaceId: "preserve-user-work",
  });
  const update = await proposal(workspace, [
    {
      kind: "update",
      path: "src/index.ts",
      content: "export const value = 4;\n",
    },
  ]);
  await workspace.applyChange({ proposal: update });
  assert.equal(
    await readFile(join(root, "dirty.txt"), "utf8"),
    "user dirty content\n",
  );
  assert.equal(
    await readFile(join(root, "untracked.txt"), "utf8"),
    "user untracked content\n",
  );

  const create = await proposal(workspace, [
    { kind: "create", path: "src/conflict.ts", content: "assistant\n" },
  ]);
  await writeFile(join(root, "src", "conflict.ts"), "user create\n");
  await assert.rejects(workspace.applyChange({ proposal: create }), (error) => {
    assert.equal(error.code, "CHANGE_CONFLICT");
    assert.equal(error.details.path, "src/conflict.ts");
    return true;
  });
  assert.equal(
    await readFile(join(root, "src", "conflict.ts"), "utf8"),
    "user create\n",
  );

  const deletion = await proposal(workspace, [
    { kind: "delete", path: "src/delete.ts" },
  ]);
  await unlink(join(root, "src", "delete.ts"));
  await assert.rejects(
    workspace.applyChange({ proposal: deletion }),
    (error) => {
      assert.equal(error.code, "CHANGE_CONFLICT");
      assert.equal(error.details.path, "src/delete.ts");
      assert.equal(error.details.actualVersion, "missing");
      assert.match(error.userAction, /Review a new proposal/);
      return true;
    },
  );
});

test("rejects a target replaced by an escaping symlink after review", async () => {
  const root = await fixture();
  const outside = await mkdtemp(join(tmpdir(), "workspace-edit-outside-"));
  const outsideFile = join(outside, "outside.ts");
  await writeFile(outsideFile, "outside remains\n");
  const workspace = await openLocalWorkspace({
    root,
    workspaceId: "edit-symlink-race",
  });
  const change = await proposal(workspace, [
    {
      kind: "update",
      path: "src/index.ts",
      content: "assistant content\n",
    },
  ]);
  await unlink(join(root, "src", "index.ts"));
  await symlink(outsideFile, join(root, "src", "index.ts"));

  await assert.rejects(workspace.applyChange({ proposal: change }), {
    code: "WORKSPACE_OUTSIDE_ROOT",
  });
  assert.equal(await readFile(outsideFile, "utf8"), "outside remains\n");
});

test("rejects duplicate application after the workspace adapter restarts", async () => {
  const root = await fixture();
  const first = await openLocalWorkspace({
    root,
    workspaceId: "restart-replay",
  });
  const change = await proposal(first, [
    {
      kind: "update",
      path: "src/index.ts",
      content: "export const value = 9;\n",
    },
  ]);
  const receipt = await first.applyChange({ proposal: change });
  assert.equal(receipt.status, "applied");

  const reopened = await openLocalWorkspace({
    root,
    workspaceId: "restart-replay",
  });
  await assert.rejects(reopened.applyChange({ proposal: change }), (error) => {
    assert.equal(error.code, "CHANGE_ALREADY_APPLIED");
    assert.equal(error.details.proposalId, change.id);
    assert.equal(error.details.digest, change.digest);
    return true;
  });
  assert.equal(
    await readFile(join(root, "src", "index.ts"), "utf8"),
    "export const value = 9;\n",
  );
});

test("reconciles interrupted multi-file progress into a change-specific recovery", async () => {
  const root = await fixture();
  await writeFile(join(root, "src", "second.ts"), "export const second = 1;\n");
  const workspace = await openLocalWorkspace({
    root,
    workspaceId: "interrupted-apply",
  });
  const change = await proposal(workspace, [
    {
      kind: "update",
      path: "src/index.ts",
      content: "export const value = 2;\n",
    },
    {
      kind: "update",
      path: "src/second.ts",
      content: "export const second = 2;\n",
    },
  ]);
  const originalInspect = workspace.inspectChange.bind(workspace);
  let inspections = 0;
  workspace.inspectChange = async (...args) => {
    inspections += 1;
    if (inspections === 5) throw new Error("simulated interruption");
    return originalInspect(...args);
  };
  const partial = await workspace.applyChange({ proposal: change });
  assert.equal(partial.status, "partial");
  assert.equal(partial.operations.length, 1);
  assert.equal(partial.recovery.id, `recovery:${change.digest}`);
  assert.deepEqual(partial.recovery.affectedPaths, [
    "src/index.ts",
    "src/second.ts",
  ]);

  const reopened = await openLocalWorkspace({
    root,
    workspaceId: "interrupted-apply",
  });
  const reconciled = await reopened.reconcileChanges();
  assert.equal(reconciled.recoveries.length, 1);
  assert.equal(reconciled.recoveries[0].digest, change.digest);
  assert.equal(reconciled.recoveries[0].completedOperations, 1);
  assert.equal(
    await readFile(join(root, "src", "index.ts"), "utf8"),
    "export const value = 2;\n",
  );
  assert.equal(
    await readFile(join(root, "src", "second.ts"), "utf8"),
    "export const second = 1;\n",
  );
});

test("recovery stops on newer content and restores only the interrupted change", async () => {
  const root = await fixture();
  await writeFile(join(root, "src", "second.ts"), "export const second = 1;\n");
  const workspace = await openLocalWorkspace({
    root,
    workspaceId: "safe-recovery",
  });
  const change = await proposal(workspace, [
    {
      kind: "update",
      path: "src/index.ts",
      content: "export const value = 2;\n",
    },
    {
      kind: "update",
      path: "src/second.ts",
      content: "export const second = 2;\n",
    },
  ]);
  const originalInspect = workspace.inspectChange.bind(workspace);
  let inspections = 0;
  workspace.inspectChange = async (...args) => {
    inspections += 1;
    if (inspections === 5) throw new Error("simulated interruption");
    return originalInspect(...args);
  };
  const partial = await workspace.applyChange({ proposal: change });
  const recovery = partial.recovery;

  const reopened = await openLocalWorkspace({
    root,
    workspaceId: "safe-recovery",
  });
  await writeFile(join(root, "src", "index.ts"), "newer user content\n");
  await assert.rejects(reopened.recoverChange({ recovery }), (error) => {
    assert.equal(error.code, "RECOVERY_CONFLICT");
    assert.equal(error.details.path, "src/index.ts");
    assert.match(error.userAction, /Preserve the newer content/);
    return true;
  });
  assert.equal(
    await readFile(join(root, "src", "index.ts"), "utf8"),
    "newer user content\n",
  );

  await writeFile(join(root, "src", "index.ts"), "export const value = 2;\n");
  const receipt = await reopened.recoverChange({ recovery });
  assert.equal(receipt.status, "recovered");
  assert.deepEqual(
    receipt.operations.map((operation) => operation.action),
    ["restored", "unchanged"],
  );
  assert.equal(
    await readFile(join(root, "src", "index.ts"), "utf8"),
    "export const value = 1;\n",
  );
  assert.equal(
    await readFile(join(root, "src", "second.ts"), "utf8"),
    "export const second = 1;\n",
  );
  assert.deepEqual(await reopened.reconcileChanges(), {
    schemaVersion: 1,
    recoveries: [],
  });
});
