import assert from "node:assert/strict";
import test from "node:test";

import { assessValidationPolicy } from "../dist/validation-policy.js";

test("validation truthfully uses saved disk files and rejects dirty buffers", () => {
  const saved = assessValidationPolicy([
    {
      path: "a.ts",
      text: "a",
      documentVersion: 1,
      modifiedAt: "now",
      dirty: false,
    },
  ]);
  assert.equal(saved.allowed, true);
  assert.equal(saved.basis, "saved-files");
  assert.match(saved.disclosure, /saved files on disk/);

  const dirty = assessValidationPolicy([
    {
      path: "b.ts",
      text: "b",
      documentVersion: 2,
      modifiedAt: "now",
      dirty: true,
    },
    {
      path: "a.ts",
      text: "a",
      documentVersion: 2,
      modifiedAt: "now",
      dirty: true,
    },
  ]);
  assert.equal(dirty.allowed, false);
  assert.deepEqual(dirty.dirtyPaths, ["a.ts", "b.ts"]);
  assert.match(dirty.disclosure, /not materialized/);
});
