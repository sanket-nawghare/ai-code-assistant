import { readFile } from "node:fs/promises";

const artifactPath = process.argv[2];
if (!artifactPath) {
  throw new Error(
    "usage: node scripts/check-benchmark-budgets.mjs <benchmark.json>",
  );
}

const artifact = JSON.parse(await readFile(artifactPath, "utf8"));
const limits = {
  firstUsefulMs: 25,
  durationMs: 25,
  peakRssBytes: 80 * 1024 * 1024,
  eventBytes: 20 * 1024,
  outputBytes: 1024,
  inputTokens: 1024,
  outputTokens: 640,
  cancellationMs: 1,
};

const failures = [];
for (const [scenario, result] of Object.entries(artifact.deterministic ?? {})) {
  for (const [metric, ceiling] of Object.entries(limits)) {
    const value = result.summary?.[metric]?.p95;
    if (value !== null && value !== undefined && value > ceiling) {
      failures.push(`${scenario}.${metric}: ${value} > ${ceiling}`);
    }
  }
  for (const sample of result.samples ?? []) {
    if (sample.retries !== 0) {
      failures.push(`${scenario}.retries: ${sample.retries} > 0`);
    }
  }
}

if (failures.length > 0) {
  console.error(`Benchmark budget failures:\n${failures.join("\n")}`);
  process.exitCode = 1;
} else {
  console.log("All deterministic benchmark budgets pass.");
}
