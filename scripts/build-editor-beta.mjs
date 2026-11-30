import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createVSIX } from "@vscode/vsce";

const root = resolve(new URL("..", import.meta.url).pathname);
const output = resolve(root, process.argv[2] ?? ".release/editor-beta/0.1.0");
try {
  const existing = await readdir(output);
  if (existing.length > 0)
    throw new Error(`release directory is not empty: ${output}`);
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}
await mkdir(output, { recursive: true });

const artifactName = "ai-code-assistant-vscode-0.1.0-beta.vsix";
const artifactPath = resolve(output, artifactName);
await createVSIX({
  cwd: resolve(root, "packages/vscode"),
  packagePath: artifactPath,
  dependencies: false,
  allowMissingRepository: true,
  skipLicense: true,
  preRelease: true,
});
const content = await readFile(artifactPath);
const sha256 = createHash("sha256").update(content).digest("hex");
const metadata = await stat(artifactPath);
const manifest = {
  schemaVersion: 1,
  release: "0.1.0",
  channel: "private-local-internal-editor-beta",
  publicDistributionAuthorized: false,
  vscodeBaseline: "1.146.0",
  node: process.version,
  artifact: { name: artifactName, bytes: metadata.size, sha256 },
};
await writeFile(
  resolve(output, "release-manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
  { flag: "wx" },
);
await writeFile(resolve(output, "SHA256SUMS"), `${sha256}  ${artifactName}\n`, {
  flag: "wx",
});
await writeFile(
  resolve(output, "FEEDBACK.md"),
  `# Editor beta feedback\n\nRecord the VS Code version and host type, then cover:\n\n- Did workspace selection and context references match your intent?\n- Was native diff review sufficient before approving an edit?\n- Were dirty-buffer, denial, cancellation, and provider errors actionable?\n- Did saved-file validation accurately describe what was tested?\n- Which workflow created friction? Do not propose expanded features until the safety and truthfulness issues above are resolved.\n`,
  { flag: "wx" },
);
console.log(`Published editor beta to ${output}`);
