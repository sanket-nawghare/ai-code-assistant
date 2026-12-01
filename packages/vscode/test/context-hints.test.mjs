import assert from "node:assert/strict";
import test from "node:test";

import {
  buildEditorContextHints,
  EDITOR_HOST_HINT_LIMIT,
  EDITOR_HOST_HINT_MAX_LINES,
} from "../dist/context-hints.js";

test("active selections, diagnostics, and buffers become host-neutral hints", () => {
  const hints = buildEditorContextHints("workspace", {
    documents: [{ path: "src/a.ts", text: "one\ntwo\n", version: 7 }],
    selections: [{ path: "src/a.ts", startLine: 2, endLine: 2 }],
    diagnostics: [
      { path: "src/a.ts", startLine: 1, endLine: 1 },
      { path: "src/closed.ts", startLine: 4, endLine: 5 },
    ],
    activeDocumentPath: "src/a.ts",
  });
  assert.deepEqual(
    hints.map((hint) => hint.origin),
    ["selection", "open-document", "diagnostic", "diagnostic"],
  );
  assert.equal(hints[0].snapshot.version, "vscode-document:7");
  assert.equal(hints[1].snapshot.text, "one\ntwo\n");
  assert.equal(hints[2].startLine, 1);
  assert.equal(hints[3].snapshot, undefined);
  assert.equal(hints[3].resource.path, "src/closed.ts");
});

test("editor hints prioritize intent and stay below the SDK snippet budget", () => {
  const documents = Array.from({ length: 20 }, (_, index) => ({
    path: `src/file-${index}.ts`,
    text: Array.from({ length: 40 }, (_, line) => `line ${line + 1}`).join(
      "\n",
    ),
    version: 1,
  }));
  const hints = buildEditorContextHints("workspace", {
    documents,
    activeDocumentPath: "src/file-19.ts",
    selections: [{ path: "src/file-19.ts", startLine: 20, endLine: 40 }],
    diagnostics: Array.from({ length: 20 }, (_, index) => ({
      path: `src/file-${index}.ts`,
      startLine: 2,
      endLine: 2,
    })),
  });

  assert.equal(hints.length, EDITOR_HOST_HINT_LIMIT);
  assert.equal(hints[0].origin, "selection");
  assert.equal(hints[0].resource.path, "src/file-19.ts");
  assert.equal(
    hints[0].endLine - hints[0].startLine + 1,
    EDITOR_HOST_HINT_MAX_LINES,
  );
  assert.equal(hints[1].origin, "open-document");
  assert.equal(hints[1].resource.path, "src/file-19.ts");
});

test("explicit file mentions take priority and use open buffer snapshots", () => {
  const hints = buildEditorContextHints("workspace", {
    documents: [
      { path: "src/active.ts", text: "active", version: 1 },
      { path: "src/approval.ts", text: "approval", version: 4 },
    ],
    selections: [{ path: "src/active.ts", startLine: 1, endLine: 1 }],
    diagnostics: [],
    activeDocumentPath: "src/active.ts",
    referencedPaths: ["src/approval.ts", "src/closed.ts"],
  });

  assert.deepEqual(
    hints.slice(0, 2).map((hint) => hint.resource.path),
    ["src/approval.ts", "src/closed.ts"],
  );
  assert.equal(hints[0].origin, "host");
  assert.equal(hints[0].snapshot.version, "vscode-document:4");
  assert.equal(hints[1].snapshot, undefined);
  assert.equal(hints[2].origin, "selection");
});
