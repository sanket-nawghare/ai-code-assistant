import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const rootUrl = new URL("../", import.meta.url);
const packageDirectories = [
  "packages/core/",
  "packages/provider-gemini/",
  "packages/workspace-local/",
  "packages/storage-local/",
  "packages/cli/",
  "examples/embedded-host/",
];

for (const directory of packageDirectories) {
  const directoryUrl = new URL(directory, rootUrl);
  const manifest = JSON.parse(
    await readFile(new URL("package.json", directoryUrl), "utf8"),
  );

  assert.deepEqual(Object.keys(manifest.exports), ["."]);
  assert.equal(manifest.exports["."].types, "./dist/index.d.ts");
  assert.equal(manifest.exports["."].import, "./dist/index.js");
  assert.equal(manifest.type, "module");
  assert.equal(manifest.sideEffects, false);
  assert.equal(manifest.engines.node, ">=24 <27");
  if (!manifest.private || directory.startsWith("packages/")) {
    assert.ok(manifest.files.includes("dist"));
  }
  assert.equal(
    manifest.scripts,
    undefined,
    "published packages have no lifecycle scripts",
  );

  const declarations = await readFile(
    new URL(manifest.exports["."].types, directoryUrl),
    "utf8",
  );
  assert.ok(declarations.length > 0, `${manifest.name} declaration is empty`);
  await import(new URL(manifest.exports["."].import, directoryUrl));
}

console.log("All package root exports resolve from built artifacts.");
