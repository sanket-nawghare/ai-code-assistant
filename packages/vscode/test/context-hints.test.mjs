import assert from "node:assert/strict";
import test from "node:test";

import { buildEditorContextHints } from "../dist/context-hints.js";

test("active selections, diagnostics, and buffers become host-neutral hints", () => {
  const hints = buildEditorContextHints("workspace", {
    documents: [{ path: "src/a.ts", text: "one\ntwo\n", version: 7 }],
    selections: [{ path: "src/a.ts", startLine: 2, endLine: 2 }],
    diagnostics: [
      { path: "src/a.ts", startLine: 1, endLine: 1 },
      { path: "src/closed.ts", startLine: 4, endLine: 5 },
    ],
  });
  assert.deepEqual(
    hints.map((hint) => hint.origin),
    ["open-document", "selection", "diagnostic", "diagnostic"],
  );
  assert.equal(hints[0].snapshot.version, "vscode-document:7");
  assert.equal(hints[1].snapshot.text, "one\ntwo\n");
  assert.equal(hints[2].startLine, 1);
  assert.equal(hints[3].snapshot, undefined);
  assert.equal(hints[3].resource.path, "src/closed.ts");
});
