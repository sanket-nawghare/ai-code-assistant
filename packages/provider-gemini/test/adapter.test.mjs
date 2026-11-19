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
        'data: {"event_type":"interaction.completed","interaction":{"status":"completed","usage":{"total_input_tokens":10,"total_output_tokens":4,"total_tokens":14}}}\n\n',
      ]);
    },
  });

  assert.deepEqual(await collect(provider), [
    { type: "text.delta", text: "hello" },
    {
      type: "usage",
      usage: { inputTokens: 10, outputTokens: 4, totalTokens: 14 },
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
  });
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
