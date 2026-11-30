import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const rootUrl = new URL("../", import.meta.url);

async function readJson(relativePath) {
  return JSON.parse(await readFile(new URL(relativePath, rootUrl), "utf8"));
}

test("workspace declares the released packages and VS Code host", async () => {
  const workspace = await readFile(
    new URL("pnpm-workspace.yaml", rootUrl),
    "utf8",
  );

  assert.match(
    workspace,
    /^packages:\n {2}- packages\/\*\n {2}- examples\/\*/m,
  );

  const expectedPackages = new Map([
    ["packages/core/package.json", "@ai-code-assistant/core"],
    [
      "packages/provider-gemini/package.json",
      "@ai-code-assistant/provider-gemini",
    ],
    [
      "packages/workspace-local/package.json",
      "@ai-code-assistant/workspace-local",
    ],
    [
      "packages/executor-local/package.json",
      "@ai-code-assistant/executor-local",
    ],
    ["packages/storage-local/package.json", "@ai-code-assistant/storage-local"],
    ["packages/cli/package.json", "@ai-code-assistant/cli"],
    ["packages/vscode/package.json", "@ai-code-assistant/vscode"],
    [
      "examples/embedded-host/package.json",
      "@ai-code-assistant/example-embedded-host",
    ],
  ]);

  for (const [manifestPath, expectedName] of expectedPackages) {
    const manifest = await readJson(manifestPath);
    assert.equal(manifest.name, expectedName);
    assert.equal(manifest.version, "0.1.0");
    assert.equal(manifest.private, true);
    assert.equal(manifest.type, "module");
    if (manifestPath === "packages/vscode/package.json") {
      assert.equal(manifest.engines.vscode, "^1.146.0");
    } else {
      assert.equal(manifest.engines.node, ">=24 <27");
    }
  }
});

test("root pins the selected package manager", async () => {
  const manifest = await readJson("package.json");

  assert.equal(manifest.private, true);
  assert.equal(manifest.packageManager, "pnpm@12.21.0");
  assert.equal(manifest.engines.pnpm, ">=12 <13");
});
