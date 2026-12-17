import assert from "node:assert/strict";
import test from "node:test";

import {
  CredentialVault,
  GEMINI_SECRET_KEY,
  selectWorkspaceFolder,
} from "../dist/configuration.js";

function folder(name) {
  return { name, uri: { fsPath: `/${name}` } };
}

test("workspace selection prefers the active document then asks for multi-root", async () => {
  const first = folder("first");
  const second = folder("second");
  assert.equal(
    await selectWorkspaceFolder({
      folders: [first, second],
      activeEditor: { document: { uri: { fsPath: "/second/a.ts" } } },
      folderFor: () => second,
      choose: async () => {
        throw new Error("selection should not be shown");
      },
    }),
    second,
  );
  assert.equal(
    await selectWorkspaceFolder({
      folders: [first, second],
      activeEditor: undefined,
      folderFor: () => undefined,
      choose: async (items) => items[0],
    }),
    first,
  );
});

test("credential vault trims, reads, and deletes host-managed secrets", async () => {
  const values = new Map();
  const vault = new CredentialVault({
    get: async (key) => values.get(key),
    store: async (key, value) => values.set(key, value),
    delete: async (key) => values.delete(key),
    onDidChange: () => ({ dispose() {} }),
  });
  await vault.setGeminiApiKey("  secret  ");
  assert.equal(values.get(GEMINI_SECRET_KEY), "secret");
  assert.equal(await vault.getGeminiApiKey(), "secret");
  await vault.deleteGeminiApiKey();
  assert.equal(await vault.getGeminiApiKey(), undefined);
  await assert.rejects(() => vault.setGeminiApiKey("  "), /must not be empty/);
});
