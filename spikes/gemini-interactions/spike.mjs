import { pathToFileURL } from "node:url";

export const MODEL = "gemini-3.5-flash";
export const ENDPOINT = "https://generativelanguage.googleapis.com/v1/interactions";
export const DEFAULT_COST_CEILING_USD = 0.02;

export const MODEL_LIMITS = Object.freeze({
  inputTokens: 1_048_576,
  outputTokens: 65_536,
});

// Standard paid-tier rates through 2026-12-31. The free tier charges zero,
// but the spike fails closed against paid rates in case account tier changes.
export const STANDARD_PRICING_PER_TOKEN = Object.freeze({
  input: 0.75 / 1_000_000,
  output: 3.75 / 1_000_000,
});

const INSPECT_TOOL = Object.freeze({
  type: "function",
  name: "inspect_repository",
  description: "Return synthetic metadata for a named repository path.",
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
  return {
    tool: {
      model: MODEL,
      input:
        "Call inspect_repository exactly once with path src/synthetic.ts. Do not answer from memory.",
      tools: [INSPECT_TOOL],
      stream: true,
      store: false,
      generation_config: {
        max_output_tokens: 256,
        thinking_level: "low",
        tool_choice: "any",
      },
    },
    cancellation: {
      model: MODEL,
      input:
        "List integers from 1 through 10000, one per line. This is synthetic cancellation-test data.",
      stream: true,
      store: false,
      generation_config: { max_output_tokens: 512, thinking_level: "low" },
    },
  };
}

export function estimateWorstCaseCostUsd(requests) {
  return Object.values(requests).reduce((total, request) => {
    const estimatedInputTokens =
      estimateTokens(String(request.input)) + estimateTokens(JSON.stringify(request.tools ?? [])) + 256;
    return (
      total +
      estimatedInputTokens * STANDARD_PRICING_PER_TOKEN.input +
      request.generation_config.max_output_tokens * STANDARD_PRICING_PER_TOKEN.output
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
  const input =
    usage.total_input_tokens ?? usage.prompt_tokens ?? usage.input_tokens ?? 0;
  const output =
    usage.total_output_tokens ?? usage.completion_tokens ?? usage.output_tokens ?? 0;
  const thought = usage.total_thought_tokens ?? 0;
  return (
    input * STANDARD_PRICING_PER_TOKEN.input +
    (output + thought) * STANDARD_PRICING_PER_TOKEN.output
  );
}

export function normalizeHttpError(status, body, headers = new Headers()) {
  const providerCode = body?.error?.details?.find(
    (detail) => typeof detail?.reason === "string",
  )?.reason;
  const code = providerCode ?? body?.error?.status ?? "unknown";
  const authentication =
    status === 401 || status === 403 || code === "API_KEY_INVALID" || code === "UNAUTHENTICATED";
  return {
    kind:
      authentication
        ? "authentication"
        : status === 429
          ? "rate_limit"
          : status >= 500
            ? "provider_unavailable"
            : "invalid_request",
    status,
    code,
    message: body?.error?.message ?? `Gemini request failed with HTTP ${status}`,
    retryAfter: headers.get("retry-after") ?? undefined,
    retryable: status === 408 || status === 409 || status === 429 || status >= 500,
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
      if (data && data !== "[DONE]") yield JSON.parse(data);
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

async function postInteraction({ apiKey, request, signal }) {
  const deadlineSignal = AbortSignal.timeout(30_000);
  const requestSignal = signal ? AbortSignal.any([signal, deadlineSignal]) : deadlineSignal;
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(request),
    signal: requestSignal,
  });

  if (!response.ok) {
    const responseText = await response.text();
    let body;
    try {
      body = JSON.parse(responseText);
    } catch {
      const sseData = responseText
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      try {
        body = sseData ? JSON.parse(sseData) : undefined;
      } catch {
        body = responseText ? { error: { message: responseText.slice(0, 500) } } : undefined;
      }
    }
    throw Object.assign(new Error("Gemini request failed."), {
      providerError: normalizeHttpError(response.status, body, response.headers),
    });
  }

  if (request.stream) {
    if (!response.body) throw new Error("Gemini response did not include a stream body.");
    return parseSse(response.body);
  }
  return response.json();
}

export async function verifyAuthenticationError() {
  try {
    await postInteraction({
      apiKey: "intentionally-invalid-spike-key",
      request: {
        model: MODEL,
        input: "Synthetic authentication error check.",
        store: false,
        generation_config: { max_output_tokens: 1 },
      },
    });
  } catch (error) {
    if (error.providerError?.kind === "authentication") return error.providerError;
    // The Interactions endpoint currently returns an empty HTTP 400 for a
    // syntactically invalid key, so the deliberately invalid probe supplies
    // the missing semantic context without weakening general 400 handling.
    if (error.providerError?.status === 400 && error.providerError?.code === "unknown") {
      return { ...error.providerError, kind: "authentication", code: "invalid_api_key" };
    }
    throw error;
  }
  throw new Error("Invalid credentials unexpectedly succeeded.");
}

export async function runToolStreaming(apiKey, request) {
  const eventTypes = [];
  let toolCall;
  let argumentsText = "";
  let terminalInteraction;

  for await (const event of await postInteraction({ apiKey, request })) {
    eventTypes.push(event.event_type);
    if (event.event_type === "step.start" && event.step?.type === "function_call") {
      toolCall = { id: event.step.id, name: event.step.name };
    }
    if (event.event_type === "step.delta" && event.delta?.type === "arguments_delta") {
      argumentsText += event.delta.arguments ?? "";
    }
    if (event.event_type === "interaction.completed") {
      terminalInteraction = event.interaction;
    }
    if (event.event_type === "interaction.failed" || event.event_type === "error") {
      throw Object.assign(new Error(`Gemini emitted ${event.event_type}.`), {
        providerError: {
          kind: "provider_stream_error",
          code: event.error?.code ?? event.interaction?.error?.code ?? "unknown",
          message:
            event.error?.message ??
            event.interaction?.error?.message ??
            `Gemini emitted ${event.event_type}.`,
          retryable: false,
        },
      });
    }
  }

  if (!toolCall) throw new Error("The stream did not produce a function call.");
  const toolArguments = JSON.parse(argumentsText || "{}");
  if (toolCall.name !== "inspect_repository" || toolArguments.path !== "src/synthetic.ts") {
    throw new Error("The function call did not match the synthetic request.");
  }
  if (!terminalInteraction?.usage) throw new Error("The terminal event omitted usage.");

  return {
    eventTypes: [...new Set(eventTypes)],
    toolName: toolCall.name,
    toolArguments,
    responseStatus: terminalInteraction.status,
    usage: terminalInteraction.usage,
    observedPaidTierCostUsd: observedCostUsd(terminalInteraction.usage),
  };
}

export async function runCancellation(apiKey, request) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("cancellation deadline"), 3_000);
  let sawStreamEvent = false;

  try {
    for await (const event of await postInteraction({
      apiKey,
      request,
      signal: controller.signal,
    })) {
      sawStreamEvent = true;
      if (event.event_type === "step.delta" && event.delta?.type === "text") {
        controller.abort("first text delta");
      }
    }
  } catch (error) {
    if (controller.signal.aborted) {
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
    process.env.GEMINI_SPIKE_COST_CEILING_USD ?? DEFAULT_COST_CEILING_USD,
  );
  const maximumUsd = assertWithinCostCeiling(requests, ceiling);
  const args = new Set(process.argv.slice(2));
  const preflight = {
    provider: "Google Gemini",
    endpoint: "Interactions API",
    model: MODEL,
    modelLimits: MODEL_LIMITS,
    storage: false,
    freeTierPriceUsd: 0,
    maximumOutputTokens: Object.values(requests).reduce(
      (sum, request) => sum + request.generation_config.max_output_tokens,
      0,
    ),
    worstCasePaidTierCostUsd: maximumUsd,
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

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is required for the credentialed spike. Run --preflight or --auth-error-only without it.",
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
          error: error?.message ?? String(error),
          errorName: error?.name,
          providerError: error?.providerError,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  });
}
