import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("activation is command-scoped and the editor workflows are keyboard accessible", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("package.json", root), "utf8"),
  );
  assert.ok(manifest.activationEvents.length > 0);
  assert.ok(
    manifest.activationEvents.every((event) =>
      /^(onCommand:aiCodeAssistant\.|onView:aiCodeAssistant\.chat$)/.test(
        event,
      ),
    ),
  );
  assert.ok(!manifest.activationEvents.includes("*"));
  assert.deepEqual(
    new Set(manifest.contributes.keybindings.map(({ command }) => command)),
    new Set(["aiCodeAssistant.ask", "aiCodeAssistant.cancel"]),
  );
});

test("manifest labels and restricted-workspace declarations are readable", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("package.json", root), "utf8"),
  );
  for (const command of manifest.contributes.commands) {
    assert.match(command.title, /^AI Code Assistant: [A-Z]/);
  }
  assert.equal(manifest.capabilities.untrustedWorkspaces.supported, "limited");
  assert.match(
    manifest.capabilities.untrustedWorkspaces.description,
    /disabled until the workspace is trusted/,
  );
  assert.equal(manifest.capabilities.virtualWorkspaces.supported, false);
});

test("activation source avoids eager network work and has bounded host scope", async () => {
  const source = await readFile(new URL("src/extension.ts", root), "utf8");
  const activate = source.slice(source.indexOf("export function activate"));
  assert.doesNotMatch(activate, /createGeminiProvider|openLocalWorkspace/);
  assert.ok(Buffer.byteLength(source) < 20_000);
  assert.match(source, /await runtime\?\.shutdown\(\)/);
});
