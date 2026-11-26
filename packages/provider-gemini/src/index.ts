import {
  SdkError,
  type JsonValue,
  type ProviderAdapter,
  type ProviderEvent,
  type ProviderRequest,
  type UsageSummary,
} from "@ai-code-assistant/core";

export const GEMINI_PROVIDER_KIND = "gemini" as const;
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash";
export const DEFAULT_GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1/interactions";

export interface GeminiProviderOptions {
  apiKey: string;
  model?: string;
  endpoint?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseMs?: number;
  maxOutputTokens?: number;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
  fetch?: typeof globalThis.fetch;
}

export interface GeminiRequestDiagnostics {
  attempts: number;
  retries: number;
}

interface GeminiEvent {
  event_type?: string;
  step?: { id?: string; type?: string; name?: string };
  delta?: { type?: string; text?: string; arguments?: string };
  interaction?: {
    status?: string;
    usage?: Record<string, unknown>;
    error?: { code?: string; message?: string };
  };
  error?: { code?: string; message?: string };
}

interface PendingToolCall {
  id: string;
  name: string;
  argumentsText: string;
}

function positiveInteger(value: number | undefined, fallback: number): number {
  const candidate = value ?? fallback;
  if (!Number.isSafeInteger(candidate) || candidate <= 0) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      "Gemini timeoutMs must be a positive integer.",
    );
  }
  return candidate;
}

function retryCount(value: number | undefined): number {
  const candidate = value ?? 2;
  if (!Number.isSafeInteger(candidate) || candidate < 0 || candidate > 5) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      "Gemini maxRetries must be an integer from 0 through 5.",
    );
  }
  return candidate;
}

function retryDelay(value: number | undefined): number {
  const candidate = value ?? 250;
  if (!Number.isSafeInteger(candidate) || candidate < 0 || candidate > 5_000) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      "Gemini retryBaseMs must be an integer from 0 through 5000.",
    );
  }
  return candidate;
}

function outputTokenLimit(value: number | undefined): number {
  const candidate = value ?? 512;
  if (!Number.isSafeInteger(candidate) || candidate < 1 || candidate > 65_536) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      "Gemini maxOutputTokens must be an integer from 1 through 65536.",
    );
  }
  return candidate;
}

function thinkingLevel(
  value: GeminiProviderOptions["thinkingLevel"],
): "minimal" | "low" | "medium" | "high" {
  const candidate = value ?? "low";
  if (!["minimal", "low", "medium", "high"].includes(candidate))
    throw new SdkError(
      "INVALID_CONFIGURATION",
      "Gemini thinkingLevel is unsupported.",
    );
  return candidate;
}

function requiredSecret(value: string): string {
  if (value.trim().length === 0) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      "A Gemini API key is required.",
      { userAction: "Set GEMINI_API_KEY in the host environment." },
    );
  }
  return value;
}

function requiredText(value: string, field: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      `Gemini ${field} must not be empty.`,
    );
  }
  return normalized;
}

function numberField(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

function normalizeUsage(value: Record<string, unknown>): UsageSummary {
  const inputTokens = numberField(
    value.total_input_tokens ?? value.prompt_tokens ?? value.input_tokens,
  );
  const outputTokens = numberField(
    value.total_output_tokens ?? value.completion_tokens ?? value.output_tokens,
  );
  const cachedInputTokens =
    value.total_cached_tokens ?? value.cached_input_tokens;
  const thoughtTokens = value.total_thought_tokens;
  return {
    inputTokens,
    outputTokens,
    totalTokens: numberField(value.total_tokens, inputTokens + outputTokens),
    ...(typeof cachedInputTokens === "number"
      ? { cachedInputTokens: numberField(cachedInputTokens) }
      : {}),
    ...(typeof thoughtTokens === "number"
      ? { thoughtTokens: numberField(thoughtTokens) }
      : {}),
  };
}

function isJsonObject(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseToolArguments(
  call: PendingToolCall,
): Readonly<Record<string, JsonValue>> {
  try {
    const parsed: unknown = JSON.parse(call.argumentsText || "{}");
    if (!isJsonObject(parsed)) throw new Error("not an object");
    return parsed;
  } catch {
    throw new SdkError(
      "PROVIDER_INVALID_RESPONSE",
      "Gemini returned invalid tool-call arguments.",
      { details: { toolCallId: call.id, toolName: call.name } },
    );
  }
}

function mapHttpError(status: number): SdkError {
  if (status === 401 || status === 403 || status === 400) {
    return new SdkError(
      "PROVIDER_AUTHENTICATION",
      "Gemini rejected the configured credentials.",
      { userAction: "Check GEMINI_API_KEY and its API access." },
    );
  }
  if (status === 429) {
    return new SdkError("PROVIDER_RATE_LIMIT", "Gemini rate limit exceeded.", {
      retryable: true,
    });
  }
  if (status === 408) {
    return new SdkError("PROVIDER_TIMEOUT", "Gemini request timed out.", {
      retryable: true,
    });
  }
  if (status === 409 || status >= 500) {
    return new SdkError(
      "PROVIDER_UNAVAILABLE",
      "Gemini is temporarily unavailable.",
      { retryable: true, details: { status } },
    );
  }
  return new SdkError(
    "PROVIDER_INVALID_RESPONSE",
    "Gemini rejected the provider request.",
    { details: { status } },
  );
}

function isTransientStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

function retryAfterMs(headers: Headers): number | undefined {
  const value = headers.get("retry-after");
  if (value === null) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.ceil(seconds * 1_000), 5_000);
  }
  const date = Date.parse(value);
  if (!Number.isNaN(date))
    return Math.min(Math.max(0, date - Date.now()), 5_000);
  return undefined;
}

async function waitForRetry(
  delayMs: number,
  signal: AbortSignal,
): Promise<void> {
  if (delayMs === 0) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, delayMs);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

async function* parseSse(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<GeminiEvent> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of guardedResponseBody(body)) {
    buffer += decoder.decode(chunk, { stream: true });
    let match = buffer.match(/\r?\n\r?\n/);
    while (match?.index !== undefined) {
      const block = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (data !== "" && data !== "[DONE]") {
        try {
          yield JSON.parse(data) as GeminiEvent;
        } catch {
          throw new SdkError(
            "PROVIDER_INVALID_RESPONSE",
            "Gemini returned malformed streaming data.",
          );
        }
      }
      match = buffer.match(/\r?\n\r?\n/);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim() !== "") {
    const data = buffer
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (data !== "" && data !== "[DONE]") {
      try {
        yield JSON.parse(data) as GeminiEvent;
      } catch {
        throw new SdkError(
          "PROVIDER_INVALID_RESPONSE",
          "Gemini returned malformed streaming data.",
        );
      }
    }
  }
}

async function* guardedResponseBody(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  try {
    for await (const chunk of body) yield chunk;
  } catch (error) {
    if (error instanceof SdkError) throw error;
    throw new SdkError(
      "PROVIDER_UNAVAILABLE",
      "Gemini response stream disconnected.",
      { retryable: true },
    );
  }
}

export class GeminiProvider implements ProviderAdapter {
  readonly kind = GEMINI_PROVIDER_KIND;
  readonly #apiKey: string;
  readonly #model: string;
  readonly #endpoint: string;
  readonly #timeoutMs: number;
  readonly #maxRetries: number;
  readonly #retryBaseMs: number;
  readonly #maxOutputTokens: number;
  readonly #thinkingLevel: "minimal" | "low" | "medium" | "high";
  readonly #fetch: typeof globalThis.fetch;
  #lastDiagnostics: GeminiRequestDiagnostics = { attempts: 0, retries: 0 };

  constructor(options: GeminiProviderOptions) {
    this.#apiKey = requiredSecret(options.apiKey);
    this.#model = requiredText(options.model ?? DEFAULT_GEMINI_MODEL, "model");
    this.#endpoint = requiredText(
      options.endpoint ?? DEFAULT_GEMINI_ENDPOINT,
      "endpoint",
    );
    this.#timeoutMs = positiveInteger(options.timeoutMs, 30_000);
    this.#maxRetries = retryCount(options.maxRetries);
    this.#retryBaseMs = retryDelay(options.retryBaseMs);
    this.#maxOutputTokens = outputTokenLimit(options.maxOutputTokens);
    this.#thinkingLevel = thinkingLevel(options.thinkingLevel);
    this.#fetch = options.fetch ?? globalThis.fetch;
  }

  async capabilities() {
    return {
      contractVersion: 1 as const,
      streaming: true,
      toolCalls: true,
      cancellation: true,
      usageMetadata: true,
    };
  }

  async disclosure() {
    return {
      schemaVersion: 1 as const,
      provider: "gemini",
      model: this.#model,
      remote: true,
      requestStorage: "disabled" as const,
    };
  }

  diagnostics(): GeminiRequestDiagnostics {
    return { ...this.#lastDiagnostics };
  }

  async *stream(
    request: ProviderRequest,
    signal: AbortSignal,
  ): AsyncIterable<ProviderEvent> {
    const timeoutSignal = AbortSignal.timeout(this.#timeoutMs);
    const requestSignal = AbortSignal.any([signal, timeoutSignal]);
    let response: Response | undefined;
    for (let attempt = 0; attempt <= this.#maxRetries; attempt += 1) {
      this.#lastDiagnostics = { attempts: attempt + 1, retries: attempt };
      try {
        response = await this.#fetch(this.#endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": this.#apiKey,
          },
          body: JSON.stringify({
            model: this.#model,
            input: request.input,
            ...(request.tools === undefined ? {} : { tools: request.tools }),
            stream: true,
            store: false,
            generation_config: {
              max_output_tokens: this.#maxOutputTokens,
              thinking_level: this.#thinkingLevel,
            },
          }),
          signal: requestSignal,
        });
      } catch (error) {
        if (signal.aborted) throw signal.reason ?? error;
        if (timeoutSignal.aborted) {
          throw new SdkError("PROVIDER_TIMEOUT", "Gemini request timed out.", {
            retryable: true,
          });
        }
        if (attempt === this.#maxRetries) {
          throw new SdkError("PROVIDER_UNAVAILABLE", "Gemini request failed.", {
            retryable: true,
          });
        }
        await waitForRetry(this.#retryBaseMs * 2 ** attempt, requestSignal);
        continue;
      }
      if (response.ok || !isTransientStatus(response.status)) break;
      if (attempt === this.#maxRetries) break;
      await response.body?.cancel();
      await waitForRetry(
        retryAfterMs(response.headers) ?? this.#retryBaseMs * 2 ** attempt,
        requestSignal,
      );
    }

    if (response === undefined) {
      throw new SdkError("PROVIDER_UNAVAILABLE", "Gemini request failed.", {
        retryable: true,
      });
    }
    if (!response.ok) throw mapHttpError(response.status);
    if (response.body === null) {
      throw new SdkError(
        "PROVIDER_INVALID_RESPONSE",
        "Gemini response did not include a stream.",
      );
    }

    const calls = new Map<string, PendingToolCall>();
    let activeCallId: string | undefined;
    let completed = false;
    for await (const event of parseSse(response.body)) {
      if (signal.aborted) throw signal.reason;
      if (event.event_type === "step.delta" && event.delta?.type === "text") {
        if (event.delta.text)
          yield { type: "text.delta", text: event.delta.text };
      } else if (
        event.event_type === "step.start" &&
        event.step?.type === "function_call"
      ) {
        const id = event.step.id;
        const name = event.step.name;
        if (!id || !name) {
          throw new SdkError(
            "PROVIDER_INVALID_RESPONSE",
            "Gemini returned an incomplete tool call.",
          );
        }
        activeCallId = id;
        calls.set(id, { id, name, argumentsText: "" });
      } else if (
        event.event_type === "step.delta" &&
        event.delta?.type === "arguments_delta"
      ) {
        const call = activeCallId ? calls.get(activeCallId) : undefined;
        if (!call) {
          throw new SdkError(
            "PROVIDER_INVALID_RESPONSE",
            "Gemini returned tool arguments without a tool call.",
          );
        }
        call.argumentsText += event.delta.arguments ?? "";
      } else if (
        event.event_type === "interaction.failed" ||
        event.event_type === "error"
      ) {
        throw new SdkError(
          "PROVIDER_INVALID_RESPONSE",
          "Gemini reported a streaming error.",
          {
            details: {
              providerCode:
                event.error?.code ??
                event.interaction?.error?.code ??
                "unknown",
            },
          },
        );
      } else if (event.event_type === "interaction.completed") {
        if (event.interaction?.usage) {
          yield {
            type: "usage",
            usage: normalizeUsage(event.interaction.usage),
          };
        }
        for (const call of calls.values()) {
          yield {
            type: "tool.call",
            id: call.id,
            name: call.name,
            arguments: parseToolArguments(call),
          };
        }
        completed = true;
        yield { type: "completed" };
      }
    }
    if (!completed) {
      throw new SdkError(
        "PROVIDER_INVALID_RESPONSE",
        "Gemini stream ended without a completion event.",
      );
    }
  }
}

export function createGeminiProvider(
  options: GeminiProviderOptions,
): ProviderAdapter {
  return new GeminiProvider(options);
}
