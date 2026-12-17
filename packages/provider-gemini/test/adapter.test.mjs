import assert from "node:assert/strict";
import test from "node:test";

import { SdkError } from "@ai-code-assistant/core";
import { GeminiProvider } from "@ai-code-assistant/provider-gemini";

function streamResponse(blocks, status = 200) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const block of blocks) controller.enqueue(encoder.encode(block));
        controller.close();
      },
    }),
    { status },
  );
}

async function collect(provider, signal = new AbortController().signal) {
  const events = [];
  for await (const event of provider.stream(
    { sessionId: "session-1", runId: "run-1", input: "hello" },
    signal,
  )) {
    events.push(event);
  }
  return events;
}

test("forwards provider-neutral tool declarations", async () => {
  let body;
  const provider = new GeminiProvider({
    apiKey: "test-secret",
    fetch: async (_url, init) => {
      body = JSON.parse(init.body);
      return streamResponse([
        'data: {"event_type":"interaction.completed","interaction":{}}\n\n',
      ]);
    },
  });
  const tools = [
    {
      type: "function",
      name: "workspace_read",
      description: "Read a file.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
        additionalProperties: false,
      },
    },
  ];
  const events = [];
  for await (const event of provider.stream(
    {
      sessionId: "session-1",
      runId: "run-1",
      input: "inspect",
      tools,
    },
    new AbortController().signal,
  )) {
    events.push(event);
  }
  assert.deepEqual(events, [{ type: "completed" }]);
  assert.deepEqual(body.tools, tools);
});

test("normalizes fragmented text, usage, and assembled tool calls", async () => {
  let request;
  const provider = new GeminiProvider({
    apiKey: "test-secret",
    fetch: async (_url, init) => {
      request = init;
      return streamResponse([
        'data: {"event_type":"step.delta","delta":{"type":"text","text":"hel',
        'lo"}}\n\ndata: {"event_type":"step.start","step":{"id":"call-1","type":"function_call","name":"inspect"}}\n\n',
        'data: {"event_type":"step.delta","delta":{"type":"arguments_delta","arguments":"{\\"path\\":"}}\n\n',
        'data: {"event_type":"step.delta","delta":{"type":"arguments_delta","arguments":"\\"src/index.ts\\"}"}}\n\n',
        'data: {"event_type":"interaction.completed","interaction":{"status":"completed","usage":{"total_input_tokens":10,"total_cached_tokens":2,"total_output_tokens":4,"total_thought_tokens":1,"total_tokens":15}}}\n\n',
      ]);
    },
  });

  assert.deepEqual(await collect(provider), [
    { type: "text.delta", text: "hello" },
    {
      type: "usage",
      usage: {
        inputTokens: 10,
        outputTokens: 4,
        totalTokens: 15,
        cachedInputTokens: 2,
        thoughtTokens: 1,
      },
    },
    {
      type: "tool.call",
      id: "call-1",
      name: "inspect",
      arguments: { path: "src/index.ts" },
    },
    { type: "completed" },
  ]);
  assert.equal(request.headers["x-goog-api-key"], "test-secret");
  assert.deepEqual(JSON.parse(request.body), {
    model: "gemini-3.5-flash",
    input: "hello",
    stream: true,
    store: false,
    generation_config: {
      max_output_tokens: 512,
      thinking_level: "low",
    },
  });
});

test("reports provider-neutral capabilities", async () => {
  const provider = new GeminiProvider({ apiKey: "test-secret" });
  assert.deepEqual(await provider.capabilities(), {
    contractVersion: 1,
    streaming: true,
    toolCalls: true,
    cancellation: true,
    usageMetadata: true,
  });
  assert.deepEqual(await provider.disclosure(), {
    schemaVersion: 1,
    provider: "gemini",
    model: "gemini-3.5-flash",
    remote: true,
    requestStorage: "disabled",
  });
});

test("rejects output limits above the reviewed model maximum", () => {
  assert.throws(
    () =>
      new GeminiProvider({ apiKey: "test-secret", maxOutputTokens: 65_537 }),
    { code: "INVALID_CONFIGURATION" },
  );
});

test("supports explicit bounded thinking levels", async () => {
  let body;
  const provider = new GeminiProvider({
    apiKey: "test-secret",
    thinkingLevel: "minimal",
    fetch: async (_url, init) => {
      body = JSON.parse(init.body);
      return streamResponse([
        'data: {"event_type":"interaction.completed","interaction":{}}\n\n',
      ]);
    },
  });
  await collect(provider);
  assert.equal(body.generation_config.thinking_level, "minimal");
  assert.throws(
    () =>
      new GeminiProvider({
        apiKey: "test-secret",
        thinkingLevel: "unsupported",
      }),
    { code: "INVALID_CONFIGURATION" },
  );
});

test("retries bounded transient failures before streaming", async () => {
  let attempts = 0;
  const provider = new GeminiProvider({
    apiKey: "test-secret",
    maxRetries: 2,
    retryBaseMs: 0,
    fetch: async () => {
      attempts += 1;
      if (attempts < 3) return new Response(null, { status: 503 });
      return streamResponse([
        'data: {"event_type":"interaction.completed","interaction":{}}\n\n',
      ]);
    },
  });
  assert.deepEqual(await collect(provider), [{ type: "completed" }]);
  assert.equal(attempts, 3);
  assert.deepEqual(provider.diagnostics(), { attempts: 3, retries: 2 });
});

test("honors rate-limit retry advice within the retry budget", async () => {
  let attempts = 0;
  const provider = new GeminiProvider({
    apiKey: "test-secret",
    maxRetries: 1,
    retryBaseMs: 0,
    fetch: async () => {
      attempts += 1;
      if (attempts === 1)
        return new Response(null, {
          status: 429,
          headers: { "retry-after": "0" },
        });
      return streamResponse([
        'data: {"event_type":"interaction.completed","interaction":{}}\n\n',
      ]);
    },
  });
  assert.deepEqual(await collect(provider), [{ type: "completed" }]);
  assert.deepEqual(provider.diagnostics(), { attempts: 2, retries: 1 });
});

test("maps a mid-stream disconnect without replaying the request", async () => {
  let attempts = 0;
  const encoder = new TextEncoder();
  const provider = new GeminiProvider({
    apiKey: "test-secret",
    maxRetries: 2,
    retryBaseMs: 0,
    fetch: async () => {
      attempts += 1;
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                'data: {"event_type":"step.delta","delta":{"type":"text","text":"partial"}}\n\n',
              ),
            );
            controller.error(new Error("private upstream details"));
          },
        }),
        { status: 200 },
      );
    },
  });
  await assert.rejects(
    () => collect(provider),
    (error) => {
      assert.equal(error.code, "PROVIDER_UNAVAILABLE");
      assert.doesNotMatch(error.message, /private upstream/);
      return true;
    },
  );
  assert.equal(attempts, 1);
});

test("does not retry authentication or stream failures", async () => {
  let authenticationAttempts = 0;
  const authentication = new GeminiProvider({
    apiKey: "test-secret",
    maxRetries: 5,
    retryBaseMs: 0,
    fetch: async () => {
      authenticationAttempts += 1;
      return new Response(null, { status: 403 });
    },
  });
  await assert.rejects(() => collect(authentication), {
    code: "PROVIDER_AUTHENTICATION",
  });
  assert.equal(authenticationAttempts, 1);

  let streamAttempts = 0;
  const streamFailure = new GeminiProvider({
    apiKey: "test-secret",
    maxRetries: 5,
    retryBaseMs: 0,
    fetch: async () => {
      streamAttempts += 1;
      return streamResponse([
        'data: {"event_type":"error","error":{"code":"bad"}}\n\n',
      ]);
    },
  });
  await assert.rejects(() => collect(streamFailure), {
    code: "PROVIDER_INVALID_RESPONSE",
  });
  assert.equal(streamAttempts, 1);
});

test("maps HTTP failures without exposing response bodies", async () => {
  const provider = new GeminiProvider({
    apiKey: "private-key",
    fetch: async () =>
      new Response("private-key vendor payload", { status: 403 }),
  });
  await assert.rejects(
    () => collect(provider),
    (error) => {
      assert.ok(error instanceof SdkError);
      assert.equal(error.code, "PROVIDER_AUTHENTICATION");
      assert.doesNotMatch(error.message, /private-key|vendor payload/);
      return true;
    },
  );
});

test("rejects malformed streams and invalid tool arguments", async () => {
  const malformed = new GeminiProvider({
    apiKey: "test-secret",
    fetch: async () => streamResponse(['data: {"bad"\n\n']),
  });
  await assert.rejects(() => collect(malformed), {
    code: "PROVIDER_INVALID_RESPONSE",
  });

  const badTool = new GeminiProvider({
    apiKey: "test-secret",
    fetch: async () =>
      streamResponse([
        'data: {"event_type":"step.start","step":{"id":"1","type":"function_call","name":"inspect"}}\n\n',
        'data: {"event_type":"step.delta","delta":{"type":"arguments_delta","arguments":"[1]"}}\n\n',
        'data: {"event_type":"interaction.completed","interaction":{}}\n\n',
      ]),
  });
  await assert.rejects(() => collect(badTool), {
    code: "PROVIDER_INVALID_RESPONSE",
  });
});

test("passes cancellation to fetch", async () => {
  const controller = new AbortController();
  const provider = new GeminiProvider({
    apiKey: "test-secret",
    fetch: async (_url, init) => {
      controller.abort(new Error("host disconnected"));
      throw init.signal.reason;
    },
  });
  await assert.rejects(
    () => collect(provider, controller.signal),
    /host disconnected/,
  );
});
