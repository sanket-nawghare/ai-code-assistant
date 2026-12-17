import os from "node:os";
import process from "node:process";

import { createAssistant, SdkError } from "../packages/core/dist/index.js";
import {
  DEFAULT_GEMINI_MODEL,
  GeminiProvider,
} from "../packages/provider-gemini/dist/index.js";

const WARMUPS = 5;
const SAMPLES = 20;
const LIVE_SAMPLES = 3;
const LIVE_PER_RUN_CEILING_USD = 0.02;
const LIVE_AGGREGATE_CEILING_USD = 0.06;
const LIVE_EXPECTED_RESPONSE = "FOUNDATION_OK";
const LIVE_PASS_THRESHOLD = 2;
const LIVE_MODEL = process.env.GEMINI_BASELINE_MODEL ?? DEFAULT_GEMINI_MODEL;
const STANDARD_PRICING_PER_MILLION = Object.freeze({
  "gemini-3.5-flash": { input: 1.5, output: 9 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.8-flash": { input: 0.75, output: 3.75 },
});

const fixtures = Object.freeze({
  small: {
    id: "FX-SMALL-TS",
    representation: "metadata-only foundation proxy",
    fileCount: 25,
    byteCount: 81_920,
  },
  medium: {
    id: "FX-MEDIUM-TS",
    representation: "metadata-only foundation proxy",
    fileCount: 1_000,
    byteCount: 10_485_760,
  },
});

const workspace = {
  kind: "benchmark-workspace",
  async capabilities() {
    return { contractVersion: 1, read: false, write: false };
  },
};

function successProvider(chunks, usage) {
  return {
    kind: "benchmark-success",
    async capabilities() {
      return { contractVersion: 1, streaming: true };
    },
    async *stream() {
      for (const text of chunks) yield { type: "text.delta", text };
      yield { type: "usage", usage };
      yield { type: "completed" };
    },
  };
}

function scenarioProvider(scenario) {
  if (scenario === "small-read-only") {
    return successProvider(["small foundation result"], {
      inputTokens: 32,
      outputTokens: 4,
      totalTokens: 36,
    });
  }
  if (scenario === "medium-read-only") {
    return successProvider(
      Array.from({ length: 32 }, (_, index) => `medium-${index};`),
      { inputTokens: 512, outputTokens: 128, totalTokens: 640 },
    );
  }
  if (scenario === "tool-call-success") {
    return {
      kind: "benchmark-tool-call",
      async capabilities() {
        return { contractVersion: 1, streaming: true, toolCalls: true };
      },
      async *stream() {
        yield {
          type: "tool.call",
          id: "synthetic-call",
          name: "inspect_repository",
          arguments: { path: "src/synthetic.ts" },
        };
        yield { type: "text.delta", text: "synthetic tool result" };
        yield {
          type: "usage",
          usage: { inputTokens: 48, outputTokens: 8, totalTokens: 56 },
        };
        yield { type: "completed" };
      },
    };
  }
  if (scenario === "provider-error") {
    return {
      kind: "benchmark-error",
      async capabilities() {
        return { contractVersion: 1, streaming: true };
      },
      async *stream() {
        yield* [];
        throw new SdkError(
          "PROVIDER_UNAVAILABLE",
          "Synthetic provider unavailable.",
          { retryable: true },
        );
      },
    };
  }
  if (scenario === "slow-consumer") {
    return successProvider(
      Array.from(
        { length: 200 },
        (_, index) => `chunk-${index}-${"x".repeat(48)}`,
      ),
      { inputTokens: 64, outputTokens: 512, totalTokens: 576 },
    );
  }
  return {
    kind: "benchmark-cancellation",
    async capabilities() {
      return { contractVersion: 1, streaming: true, cancellation: true };
    },
    async *stream(_request, signal) {
      await new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      });
      yield { type: "completed" };
    },
  };
}

function byteLength(value) {
  return new TextEncoder().encode(value).byteLength;
}

async function measureCoreRun(scenario) {
  const controller = new AbortController();
  const assistant = createAssistant({
    provider: scenarioProvider(scenario),
    workspace,
    limits: {
      elapsedMs: 5_000,
      modelCalls: 1,
      toolCalls: 1,
      inputTokens: 2_000,
      outputTokens: 1_000,
      bytesRead: 0,
      cancellationGraceMs: 50,
      eventQueueBytes: scenario === "slow-consumer" ? 1_024 : 64 * 1_024,
      commandOutputBytes: 0,
      repairAttempts: 0,
    },
  });
  let peakRssBytes = process.memoryUsage.rss();
  const memoryTimer = setInterval(() => {
    peakRssBytes = Math.max(peakRssBytes, process.memoryUsage.rss());
  }, 1);
  const started = performance.now();
  let cancellationStarted;
  let firstUsefulMs;
  let eventBytes = 0;
  let outputBytes = 0;
  let eventCount = 0;
  try {
    const session = await assistant.createSession({ workspaceId: scenario });
    const run = session.start({
      input: `Synthetic ${scenario} foundation benchmark.`,
      signal: controller.signal,
    });
    if (scenario === "cancellation") {
      setTimeout(() => {
        cancellationStarted = performance.now();
        controller.abort(new Error("synthetic cancellation"));
      }, 2);
    }
    const consume = async () => {
      for await (const event of run.events) {
        const now = performance.now();
        if (
          firstUsefulMs === undefined &&
          (event.type === "message.delta" ||
            event.type === "run.failed" ||
            event.type === "run.cancelled")
        ) {
          firstUsefulMs = now - started;
        }
        eventBytes += byteLength(JSON.stringify(event));
        eventCount += 1;
        if (event.type === "message.delta") {
          outputBytes += byteLength(event.payload.text);
        }
      }
    };
    const eventPromise =
      scenario === "slow-consumer"
        ? run.result.then(() => consume())
        : consume();
    const result = await run.result;
    await eventPromise;
    const finished = performance.now();
    await session.close();
    return {
      status: result.status,
      firstUsefulMs: firstUsefulMs ?? finished - started,
      durationMs: finished - started,
      peakRssBytes,
      eventBytes,
      outputBytes,
      eventCount,
      filesSelected: 0,
      bytesSelected: 0,
      usage: result.usage,
      modelCalls: 1,
      toolCalls: scenario === "tool-call-success" ? 1 : 0,
      retries: 0,
      cancellationMs:
        cancellationStarted === undefined
          ? null
          : finished - cancellationStarted,
    };
  } finally {
    clearInterval(memoryTimer);
    await assistant.dispose();
  }
}

function nearestRank(values, percentile) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1)];
}

function numericSummary(samples, select) {
  const values = samples
    .map(select)
    .filter((value) => typeof value === "number");
  if (values.length === 0) {
    return { median: null, p95: null, maximum: null, sampleCount: 0 };
  }
  return {
    median: nearestRank(values, 50),
    p95: nearestRank(values, 95),
    maximum: Math.max(...values),
    sampleCount: values.length,
  };
}

function summarize(samples) {
  return {
    firstUsefulMs: numericSummary(samples, (sample) => sample.firstUsefulMs),
    durationMs: numericSummary(samples, (sample) => sample.durationMs),
    peakRssBytes: numericSummary(samples, (sample) => sample.peakRssBytes),
    eventBytes: numericSummary(samples, (sample) => sample.eventBytes),
    outputBytes: numericSummary(samples, (sample) => sample.outputBytes),
    inputTokens: numericSummary(samples, (sample) => sample.usage.inputTokens),
    outputTokens: numericSummary(
      samples,
      (sample) => sample.usage.outputTokens,
    ),
    cancellationMs: numericSummary(samples, (sample) => sample.cancellationMs),
  };
}

async function deterministicResults() {
  const scenarios = [
    "small-read-only",
    "medium-read-only",
    "tool-call-success",
    "provider-error",
    "slow-consumer",
    "cancellation",
  ];
  const results = {};
  for (const scenario of scenarios) {
    for (let index = 0; index < WARMUPS; index += 1) {
      await measureCoreRun(scenario);
    }
    const samples = [];
    for (let index = 0; index < SAMPLES; index += 1) {
      samples.push(await measureCoreRun(scenario));
    }
    results[scenario] = { summary: summarize(samples), samples };
  }
  return results;
}

function observedCostUsd(usage) {
  const pricing = STANDARD_PRICING_PER_MILLION[LIVE_MODEL];
  if (!pricing)
    throw new Error(`No reviewed pricing for live model ${LIVE_MODEL}.`);
  return (
    (usage.inputTokens * pricing.input +
      (usage.outputTokens + (usage.thoughtTokens ?? 0)) * pricing.output) /
    1_000_000
  );
}

async function measureLive(apiKey) {
  const provider = new GeminiProvider({
    apiKey,
    model: LIVE_MODEL,
    timeoutMs: 30_000,
    maxRetries: 2,
    retryBaseMs: 250,
    maxOutputTokens: 32,
    thinkingLevel: "minimal",
  });
  const assistant = createAssistant({
    provider,
    workspace,
    limits: {
      elapsedMs: 45_000,
      modelCalls: 1,
      toolCalls: 0,
      inputTokens: 256,
      outputTokens: 32,
      bytesRead: 0,
      cancellationGraceMs: 1_000,
      eventQueueBytes: 16 * 1_024,
      commandOutputBytes: 0,
      repairAttempts: 0,
    },
  });
  const started = performance.now();
  let firstUsefulMs;
  let eventBytes = 0;
  let outputBytes = 0;
  let outputText = "";
  let peakRssBytes = process.memoryUsage.rss();
  const memoryTimer = setInterval(() => {
    peakRssBytes = Math.max(peakRssBytes, process.memoryUsage.rss());
  }, 2);
  try {
    const session = await assistant.createSession({
      workspaceId: "synthetic-live",
    });
    const run = session.start({
      input: "Synthetic foundation check. Reply with exactly FOUNDATION_OK.",
    });
    const consume = (async () => {
      for await (const event of run.events) {
        eventBytes += byteLength(JSON.stringify(event));
        if (event.type === "message.delta") {
          firstUsefulMs ??= performance.now() - started;
          outputBytes += byteLength(event.payload.text);
          outputText += event.payload.text;
        }
      }
    })();
    const result = await run.result;
    await consume;
    const durationMs = performance.now() - started;
    await session.close();
    if (result.status !== "completed") {
      throw new Error(
        `Live run failed with ${result.error?.code ?? result.status}.`,
      );
    }
    const costUsd = observedCostUsd(result.usage);
    if (costUsd > LIVE_PER_RUN_CEILING_USD) {
      throw new Error(
        "Live run exceeded the paid-tier-equivalent cost ceiling.",
      );
    }
    return {
      status: result.status,
      firstUsefulMs: firstUsefulMs ?? durationMs,
      durationMs,
      peakRssBytes,
      eventBytes,
      outputBytes,
      filesSelected: 0,
      bytesSelected: 0,
      usage: result.usage,
      modelCalls: 1,
      toolCalls: 0,
      ...provider.diagnostics(),
      paidTierEquivalentCostUsd: costUsd,
      responseMatched: outputText.trim() === LIVE_EXPECTED_RESPONSE,
    };
  } finally {
    clearInterval(memoryTimer);
    await assistant.dispose();
  }
}

async function liveResults() {
  if (!process.argv.includes("--live")) return { status: "not-requested" };
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is required for --live.");
  const samples = [];
  for (let index = 0; index < LIVE_SAMPLES; index += 1) {
    samples.push(await measureLive(apiKey));
  }
  const aggregateCostUsd = samples.reduce(
    (total, sample) => total + sample.paidTierEquivalentCostUsd,
    0,
  );
  if (aggregateCostUsd > LIVE_AGGREGATE_CEILING_USD) {
    throw new Error("Live samples exceeded the aggregate cost ceiling.");
  }
  const passedSamples = samples.filter(
    (sample) => sample.responseMatched,
  ).length;
  if (passedSamples < LIVE_PASS_THRESHOLD) {
    throw new Error(
      `Live response gate failed: ${passedSamples}/${LIVE_SAMPLES} samples matched.`,
    );
  }
  return {
    status: "completed",
    provider: "gemini",
    model: LIVE_MODEL,
    pricing: {
      standardUsdPerMillionTokens: STANDARD_PRICING_PER_MILLION[LIVE_MODEL],
      checkedAt: "2026-11-19",
      source: "https://ai.google.dev/gemini-api/docs/pricing",
    },
    settings: {
      storage: false,
      thinkingLevel: "minimal",
      maxOutputTokens: 32,
      maxRetries: 2,
      timeoutMs: 30_000,
    },
    perRunCostCeilingUsd: LIVE_PER_RUN_CEILING_USD,
    aggregateCostCeilingUsd: LIVE_AGGREGATE_CEILING_USD,
    aggregatePaidTierEquivalentCostUsd: aggregateCostUsd,
    responseGate: {
      expected: LIVE_EXPECTED_RESPONSE,
      passedSamples,
      requiredSamples: LIVE_PASS_THRESHOLD,
      totalSamples: LIVE_SAMPLES,
    },
    medianDurationMs: nearestRank(
      samples.map((sample) => sample.durationMs),
      50,
    ),
    samples,
  };
}

const artifact = {
  schemaVersion: 1,
  benchmark: "phase-01-library-foundation",
  recordedAt: new Date().toISOString(),
  coldWarmState: "5 unrecorded warm-ups followed by measured warm runs",
  attempts: {
    deterministicWarmups: WARMUPS,
    deterministicSamples: SAMPLES,
    liveSamples: LIVE_SAMPLES,
  },
  environment: {
    platform: process.platform,
    architecture: process.arch,
    osRelease: os.release(),
    cpu: os.cpus()[0]?.model ?? "unknown",
    logicalCpuCount: os.cpus().length,
    totalMemoryBytes: os.totalmem(),
    node: process.version,
    packageVersion: "0.1.0",
  },
  fixtures,
  effectiveLimits: {
    deterministic: {
      elapsedMs: 5_000,
      modelCalls: 1,
      toolCalls: 1,
      inputTokens: 2_000,
      outputTokens: 1_000,
      bytesRead: 0,
      cancellationGraceMs: 50,
      eventQueueBytes: "1024 slow-consumer; 65536 other scenarios",
      commandOutputBytes: 0,
      retries: 0,
      repairAttempts: 0,
    },
    live: {
      elapsedMs: 45_000,
      modelCalls: 1,
      toolCalls: 0,
      inputTokens: 256,
      outputTokens: 32,
      bytesRead: 0,
      cancellationGraceMs: 1_000,
      eventQueueBytes: 16_384,
      commandOutputBytes: 0,
      retries: 2,
      repairAttempts: 0,
    },
  },
  deterministic: await deterministicResults(),
  live: await liveResults(),
};

process.stdout.write(`${JSON.stringify(artifact, null, 2)}\n`);
