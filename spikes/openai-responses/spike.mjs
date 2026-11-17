import { pathToFileURL } from "node:url";

export const MODEL = "gpt-6.1-sol";
export const ENDPOINT = "https://api.openai.com/v1/responses";
export const DEFAULT_COST_CEILING_USD = 0.02;

export const MODEL_LIMITS = Object.freeze({
  contextWindowTokens: 1_050_000,
  maxInputTokens: 922_000,
  maxOutputTokens: 128_000,
});

export const STANDARD_PRICING_PER_TOKEN = Object.freeze({
  input: 2 / 1_000_000,
  cachedInput: 0.1 / 1_000_000,
  output: 10 / 1_000_000,
});

const INSPECT_TOOL = Object.freeze({
  type: "function",
  name: "inspect_repository",
  description: "Return synthetic metadata for a named repository path.",
  strict: true,
  parameters: {
    type: "object",
    properties: {
      path: { type: "string" },
    },
    required: ["path"],
    additionalProperties: false,
  },
});

export function estimateTokens(value) {
  return Math.ceil(Buffer.byteLength(value, "utf8") / 4);
}

export function buildRequests() {
  const toolInput =
    "Call inspect_repository exactly once for src/synthetic.ts. Do not answer from memory.";
  const cancellationInput =
    "List integers from 1 through 10000, one per line. This is synthetic cancellation-test data.";

  return {
    tool: {
      model: MODEL,
      input: toolInput,
      tools: [INSPECT_TOOL],
      tool_choice: "required",
      reasoning: { effort: "low" },
      max_output_tokens: 256,
      store: false,
      stream: true,
    },
    cancellation: {
      model: MODEL,
      input: cancellationInput,
      reasoning: { effort: "low" },
      max_output_tokens: 512,
      store: false,
      stream: true,
    },
  };
}

export function estimateWorstCaseCostUsd(requests) {
  return Object.values(requests).reduce((total, request) => {
    const serializedTools = JSON.stringify(request.tools ?? []);
    const estimatedInputTokens =
      estimateTokens(String(request.input)) + estimateTokens(serializedTools) + 512;
    const outputTokens = request.max_output_tokens;
    return (
      total +
      estimatedInputTokens * STANDARD_PRICING_PER_TOKEN.input +
      outputTokens * STANDARD_PRICING_PER_TOKEN.output
    );
  }, 0);
}

export function assertWithinCostCeiling(requests, ceilingUsd) {
  if (!Number.isFinite(ceilingUsd) || ceilingUsd <= 0) {
    throw new Error("The cost ceiling must be a positive finite USD amount.");
  }

  const maximumUsd = estimateWorstCaseCostUsd(requests);
  if (maximumUsd > ceilingUsd) {
    throw new Error(
      `Worst-case request cost $${maximumUsd.toFixed(6)} exceeds ceiling $${ceilingUsd.toFixed(6)}.`,
    );
  }
  return maximumUsd;
}

export function observedCostUsd(usage) {
  if (!usage) return undefined;
  const input = usage.input_tokens ?? 0;
  const cached = usage.input_tokens_details?.cached_tokens ?? 0;
  const output = usage.output_tokens ?? 0;
  const uncached = Math.max(0, input - cached);
  return (
    uncached * STANDARD_PRICING_PER_TOKEN.input +
    cached * STANDARD_PRICING_PER_TOKEN.cachedInput +
    output * STANDARD_PRICING_PER_TOKEN.output
  );
}

export function normalizeHttpError(status, body, headers = new Headers()) {
  return {
    kind:
      status === 401
        ? "authentication"
        : status === 429
          ? "rate_limit"
          : status >= 500
            ? "provider_unavailable"
            : "invalid_request",
    status,
    code: body?.error?.code ?? body?.error?.type ?? "unknown",
    message: body?.error?.message ?? `OpenAI request failed with HTTP ${status}`,
    retryAfter: headers.get("retry-after") ?? undefined,
    retryable: status === 408 || status === 409 || status === 429 || status >= 500,
  };
}

export function normalizeStreamError(event) {
  const error = event.response?.error ?? event.error ?? event;
  return {
    kind: "provider_stream_error",
    code: error?.code ?? "unknown",
    message: error?.message ?? `OpenAI stream emitted ${event.type}.`,
    param: error?.param ?? undefined,
    retryable: false,
  };
}

export async function* parseSse(chunks) {
  const decoder = new TextDecoder();
  let buffer = "";

  for await (const chunk of chunks) {
    buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    let boundary = buffer.search(/\r?\n\r?\n/);
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      const separator = buffer.slice(boundary).match(/^\r?\n\r?\n/)?.[0] ?? "\n\n";
      buffer = buffer.slice(boundary + separator.length);
      boundary = buffer.search(/\r?\n\r?\n/);
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (!data || data === "[DONE]") continue;
      yield JSON.parse(data);
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    const data = buffer
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (data && data !== "[DONE]") yield JSON.parse(data);
  }
}

async function postResponse({ apiKey, request, signal }) {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });

  if (!response.ok) {
    let body;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
    throw Object.assign(new Error("OpenAI request failed."), {
      providerError: normalizeHttpError(response.status, body, response.headers),
    });
  }

  if (!response.body) throw new Error("OpenAI response did not include a stream body.");
  return parseSse(response.body);
}

export async function verifyAuthenticationError() {
  try {
    await postResponse({
      apiKey: "intentionally-invalid-spike-key",
      request: {
        model: MODEL,
        input: "Synthetic authentication error check.",
        max_output_tokens: 1,
        store: false,
        stream: true,
      },
    });
  } catch (error) {
    if (error.providerError?.kind === "authentication") return error.providerError;
    throw error;
  }
  throw new Error("Invalid credentials unexpectedly succeeded.");
}

export async function runToolStreaming(apiKey, request) {
  const events = [];
  let completed;
  let toolCall;
  for await (const event of await postResponse({ apiKey, request })) {
    events.push(event.type);
    if (event.type === "response.output_item.done" && event.item?.type === "function_call") {
      toolCall = event.item;
    }
    if (event.type === "response.completed") completed = event.response;
    if (event.type === "response.failed" || event.type === "error") {
      throw Object.assign(new Error(`Provider emitted ${event.type}.`), {
        providerError: normalizeStreamError(event),
      });
    }
  }

  if (!toolCall) throw new Error("The stream did not produce a function call.");
  const argumentsValue = JSON.parse(toolCall.arguments);
  if (toolCall.name !== "inspect_repository" || argumentsValue.path !== "src/synthetic.ts") {
    throw new Error("The function call did not match the synthetic request.");
  }
  if (!completed?.usage) throw new Error("The completed response omitted usage.");

  return {
    eventTypes: [...new Set(events)],
    toolName: toolCall.name,
    toolArguments: argumentsValue,
    responseStatus: completed.status,
    usage: completed.usage,
    observedCostUsd: observedCostUsd(completed.usage),
  };
}

export async function runCancellation(apiKey, request) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("cancellation deadline"), 1_500);
  let sawStreamEvent = false;

  try {
    for await (const event of await postResponse({
      apiKey,
      request,
      signal: controller.signal,
    })) {
      sawStreamEvent = true;
      if (event.type === "response.output_text.delta") controller.abort("first text delta");
    }
  } catch (error) {
    if (controller.signal.aborted && error.name === "AbortError") {
      return { aborted: true, sawStreamEvent, reason: controller.signal.reason };
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (controller.signal.aborted) {
    return { aborted: true, sawStreamEvent, reason: controller.signal.reason };
  }
  throw new Error("Cancellation request completed before it could be aborted.");
}

async function main() {
  const requests = buildRequests();
  const ceiling = Number(
    process.env.OPENAI_SPIKE_COST_CEILING_USD ?? DEFAULT_COST_CEILING_USD,
  );
  const maximumUsd = assertWithinCostCeiling(requests, ceiling);
  const args = new Set(process.argv.slice(2));

  const preflight = {
    provider: "OpenAI",
    endpoint: "Responses API",
    model: MODEL,
    modelLimits: MODEL_LIMITS,
    storage: false,
    maximumOutputTokens: Object.values(requests).reduce(
      (sum, request) => sum + request.max_output_tokens,
      0,
    ),
    worstCaseCostUsd: maximumUsd,
    costCeilingUsd: ceiling,
  };

  if (args.has("--preflight")) {
    console.log(JSON.stringify(preflight, null, 2));
    return;
  }

  const authError = await verifyAuthenticationError();
  if (args.has("--auth-error-only")) {
    console.log(JSON.stringify({ preflight, authError }, null, 2));
    return;
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY is required for the credentialed spike. Run --preflight or --auth-error-only without it.",
    );
  }

  const toolStreaming = await runToolStreaming(apiKey, requests.tool);
  const cancellation = await runCancellation(apiKey, requests.cancellation);
  console.log(JSON.stringify({ preflight, authError, toolStreaming, cancellation }, null, 2));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(
      JSON.stringify(
        {
          error: error.message,
          providerError: error.providerError,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  });
}
