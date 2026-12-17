import assert from "node:assert/strict";
import test from "node:test";

import { saveAppliedFiles } from "../dist/editor-save.js";

const resource = (path) => ({ schemaVersion: 1, workspaceId: "test", path });

test("saves every created or updated file after an approved editor edit", async () => {
  const saved = [];
  await saveAppliedFiles(
    [
      { kind: "create", resource: resource("created.ts"), content: "new" },
      {
        kind: "update",
        resource: resource("updated.ts"),
        content: "changed",
        baseVersion: { value: "before" },
      },
      {
        kind: "delete",
        resource: resource("deleted.ts"),
        baseVersion: { value: "before" },
      },
    ],
    async (path) => {
      saved.push(path);
      return true;
    },
  );
  assert.deepEqual(saved, ["created.ts", "updated.ts"]);
});

test("reports an applied but unsaved editor file as a partial failure", async () => {
  await assert.rejects(
    saveAppliedFiles(
      [
        {
          kind: "update",
          resource: resource("test.sh"),
          content: "changed",
          baseVersion: { value: "before" },
        },
      ],
      async () => false,
    ),
    (error) => {
      assert.equal(error.code, "CHANGE_PARTIAL_FAILURE");
      assert.match(error.message, /could not save test\.sh/);
      assert.match(error.userAction, /Save the dirty editor manually/);
      return true;
    },
  );
});
