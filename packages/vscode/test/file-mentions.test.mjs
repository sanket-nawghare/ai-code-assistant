import assert from "node:assert/strict";
import test from "node:test";

import { extractFileMentions } from "../dist/file-mentions.js";

test("extracts safe bounded @file references", () => {
  assert.deepEqual(
    extractFileMentions(
      'Review @packages/core/src/approval.ts and @"docs/design notes.md" with @packages/core/src/approval.ts',
    ),
    ["packages/core/src/approval.ts", "docs/design notes.md"],
  );
  assert.deepEqual(
    extractFileMentions("Ignore @../secret @/etc/passwd @src/a.ts"),
    ["src/a.ts"],
  );
  assert.equal(extractFileMentions("@a.ts @b.ts @c.ts @d.ts @e.ts").length, 4);
});
