import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const output = resolve(root, process.argv[2] ?? ".release/0.1.0");
try {
  const existing = await readdir(output);
  if (existing.length > 0) {
    throw new Error(`release directory is not empty: ${output}`);
  }
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}
await mkdir(output, { recursive: true });

execFileSync(
  "pnpm",
  ["--filter", "./packages/*", "pack", "--pack-destination", output],
  {
    cwd: root,
    stdio: "pipe",
  },
);

const artifacts = [];
for (const name of (await readdir(output))
  .filter((entry) => entry.endsWith(".tgz"))
  .sort()) {
  const path = resolve(output, name);
  const content = await readFile(path);
  const metadata = await stat(path);
  artifacts.push({
    name,
    bytes: metadata.size,
    sha256: createHash("sha256").update(content).digest("hex"),
  });
}
if (artifacts.length !== 6)
  throw new Error(`expected 6 artifacts, found ${artifacts.length}`);

const manifest = {
  schemaVersion: 1,
  release: "0.1.0",
  channel: "private-local-internal",
  publicDistributionAuthorized: false,
  node: process.version,
  artifacts,
};
await writeFile(
  resolve(output, "release-manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
  {
    flag: "wx",
  },
);
await writeFile(
  resolve(output, "SHA256SUMS"),
  `${artifacts.map((artifact) => `${artifact.sha256}  ${artifact.name}`).join("\n")}\n`,
  { flag: "wx" },
);
console.log(`Published ${artifacts.length} internal artifacts to ${output}`);
