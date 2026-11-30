import assert from "node:assert/strict";
import test from "node:test";

import { evaluateHostCapabilities } from "../dist/capabilities.js";

test("trusted file workspaces support one selected local or remote root", () => {
  assert.deepEqual(
    evaluateHostCapabilities({
      trusted: true,
      scheme: "file",
      workspaceFolderCount: 2,
    }),
    { read: true, edit: true, execute: true, kind: "local", multiRoot: true },
  );
  assert.equal(
    evaluateHostCapabilities({
      trusted: true,
      scheme: "file",
      remoteName: "ssh-remote",
      workspaceFolderCount: 1,
    }).kind,
    "remote",
  );
});

test("restricted and virtual workspaces fail closed", () => {
  for (const capabilities of [
    evaluateHostCapabilities({
      trusted: false,
      scheme: "file",
      workspaceFolderCount: 1,
    }),
    evaluateHostCapabilities({
      trusted: true,
      scheme: "memfs",
      workspaceFolderCount: 1,
    }),
  ]) {
    assert.equal(capabilities.read, false);
    assert.equal(capabilities.edit, false);
    assert.equal(capabilities.execute, false);
    assert.ok(capabilities.reason);
  }
});
