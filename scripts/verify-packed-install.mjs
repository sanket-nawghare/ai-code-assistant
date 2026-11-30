import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const temporaryRoot = await mkdtemp(join(tmpdir(), "ai-code-assistant-pack-"));
const artifactDirectory = join(temporaryRoot, "artifacts");
const consumerDirectory = join(temporaryRoot, "consumer");

try {
  execFileSync(
    "pnpm",
    [
      "--filter",
      "./packages/*",
      "pack",
      "--pack-destination",
      artifactDirectory,
    ],
    {
      cwd: root,
      stdio: "pipe",
    },
  );
  await writeFile(
    join(temporaryRoot, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  const tarballs = (await readdir(artifactDirectory))
    .filter((name) => name.endsWith(".tgz"))
    .map((name) => join(artifactDirectory, name));
  if (tarballs.length !== 6)
    throw new Error(`expected 6 tarballs, found ${tarballs.length}`);

  execFileSync(
    "npm",
    [
      "install",
      "--prefix",
      consumerDirectory,
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      ...tarballs,
    ],
    { cwd: temporaryRoot, stdio: "pipe" },
  );
  await writeFile(
    join(consumerDirectory, "verify.mjs"),
    `import { SDK_CONTRACT_VERSION, SESSION_RECORD_SCHEMA_VERSION } from "@ai-code-assistant/core";
if (SDK_CONTRACT_VERSION !== 1 || SESSION_RECORD_SCHEMA_VERSION !== 1) process.exit(1);\n`,
  );
  execFileSync(process.execPath, [join(consumerDirectory, "verify.mjs")], {
    cwd: consumerDirectory,
    stdio: "pipe",
  });
  const help = execFileSync(
    join(consumerDirectory, "node_modules/.bin/ai-code-assistant"),
    ["--help"],
    {
      cwd: consumerDirectory,
      encoding: "utf8",
    },
  );
  if (!help.includes("Usage: ai-code-assistant"))
    throw new Error("packed CLI help was unavailable");
  console.log("Six tarballs installed and loaded in a clean consumer project.");
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}
