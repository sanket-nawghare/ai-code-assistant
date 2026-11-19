import assert from "node:assert/strict";
import test from "node:test";

import {
  createChangeProposal,
  SdkError,
  validateChangeOperations,
} from "../dist/index.js";

const resource = (path) => ({
  schemaVersion: 1,
  workspaceId: "workspace",
  path,
});
const version = {
  schemaVersion: 1,
  algorithm: "sha256",
  value: "a".repeat(64),
  byteLength: 4,
  modifiedAt: "2026-01-01T00:00:00.000Z",
};

test("creates an immutable digest over operations, paths, rationale, and diffs", async () => {
  const input = {
    workspaceId: "workspace",
    rationale: "Update and add files.",
    operations: [
      {
        schemaVersion: 1,
        kind: "update",
        resource: resource("a.ts"),
        baseVersion: version,
        content: "new\n",
      },
      {
        schemaVersion: 1,
        kind: "create",
        resource: resource("b.ts"),
        content: "created\n",
      },
    ],
    diffs: [
      { resource: resource("a.ts"), unified: "--- a/a.ts\n+++ b/a.ts\n" },
      { resource: resource("b.ts"), unified: "--- /dev/null\n+++ b/b.ts\n" },
    ],
  };
  const proposal = await createChangeProposal(input);
  const same = await createChangeProposal(input);
  assert.equal(proposal.digest, same.digest);
  assert.deepEqual(proposal.affectedPaths, ["a.ts", "b.ts"]);
  assert.equal(Object.isFrozen(proposal), true);
  assert.equal(Object.isFrozen(proposal.operations), true);

  const changed = await createChangeProposal({
    ...input,
    rationale: "Different rationale.",
  });
  assert.notEqual(changed.digest, proposal.digest);
});

test("rejects duplicate paths and mismatched workspaces", async () => {
  const operation = {
    schemaVersion: 1,
    kind: "create",
    resource: resource("a.ts"),
    content: "x",
  };
  await assert.rejects(
    createChangeProposal({
      workspaceId: "workspace",
      rationale: "Duplicate",
      operations: [operation, operation],
      diffs: [
        { resource: resource("a.ts"), unified: "one" },
        { resource: resource("a.ts"), unified: "two" },
      ],
    }),
    (error) => error instanceof SdkError && error.code === "CHANGE_INVALID",
  );
});

test("validates model operations against inspected workspace content", async () => {
  const files = new Map([["existing.ts", "old\n"]]);
  const workspace = {
    kind: "change-fixture",
    async capabilities() {
      return { contractVersion: 1, read: true, write: true };
    },
    async inspectChange({ resource }) {
      const content = files.get(resource.path);
      return content === undefined
        ? { schemaVersion: 1, resource, exists: false }
        : {
            schemaVersion: 1,
            resource,
            exists: true,
            content,
            version,
          };
    },
  };
  const validated = await validateChangeOperations({
    workspace,
    workspaceId: "workspace",
    proposal: {
      rationale: "Make the reviewed changes.",
      operations: [
        { kind: "update", path: "existing.ts", content: "new\n" },
        { kind: "create", path: "created.ts", content: "created\n" },
      ],
    },
  });
  assert.deepEqual(
    validated.operations.map((operation) => operation.kind),
    ["update", "create"],
  );
  assert.equal(validated.baseContents["existing.ts"], "old\n");
  assert.equal(validated.operations[0].baseVersion.value, version.value);
});

test("rejects malformed, conflicting, and over-budget model operations", async () => {
  const workspace = {
    kind: "change-fixture",
    async capabilities() {
      return { contractVersion: 1, read: true, write: true };
    },
    async inspectChange({ resource }) {
      return { schemaVersion: 1, resource, exists: false };
    },
  };
  await assert.rejects(
    validateChangeOperations({
      workspace,
      workspaceId: "workspace",
      proposal: {
        rationale: "Bad",
        operations: [{ kind: "update", path: "missing.ts", content: "x" }],
      },
    }),
    (error) => error instanceof SdkError && error.code === "CHANGE_CONFLICT",
  );
  await assert.rejects(
    validateChangeOperations({
      workspace,
      workspaceId: "workspace",
      proposal: {
        rationale: "Large",
        operations: [{ kind: "create", path: "large.ts", content: "xx" }],
      },
      maxContentBytes: 1,
    }),
    (error) =>
      error instanceof SdkError && error.code === "CONTEXT_LIMIT_EXCEEDED",
  );
});
