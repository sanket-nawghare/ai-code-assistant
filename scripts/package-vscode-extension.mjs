import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createVSIX } from "@vscode/vsce";

const root = resolve(new URL("..", import.meta.url).pathname);
const packagePath = resolve(
  root,
  process.argv[2] ??
    ".release/vscode/ai-code-assistant-internal.ai-code-assistant-vscode-0.1.0.vsix",
);
await mkdir(dirname(packagePath), { recursive: true });
await createVSIX({
  cwd: resolve(root, "packages/vscode"),
  packagePath,
  dependencies: false,
  allowMissingRepository: true,
  skipLicense: true,
  preRelease: process.argv.includes("--pre-release"),
});
console.log(`VS Code extension package is ready: ${packagePath}`);
