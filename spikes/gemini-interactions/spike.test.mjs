import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_COST_CEILING_USD,
  assertWithinCostCeiling,
  buildRequests,
  normalizeHttpError,
  observedCostUsd,
  parseSse,
} from "./spike.mjs";

test("requests are bounded, streamed, and not stored", () => {
  const requests = buildRequests();
  const maximum = assertWithinCostCeiling(requests, DEFAULT_COST_CEILING_USD);

  assert.ok(maximum > 0 && maximum < DEFAULT_COST_CEILING_USD);
  assert.equal(requests.tool.store, false);
  assert.equal(requests.tool.stream, true);
  assert.equal(requests.tool.tools[0].parameters.additionalProperties, false);
  assert.equal(requests.cancellation.store, false);
  assert.ok(requests.tool.generation_config.max_output_tokens <= 256);
  assert.ok(requests.cancellation.generation_config.max_output_tokens <= 512);
});

test("cost ceiling fails closed", () => {
  assert.throws(
    () => assertWithinCostCeiling(buildRequests(), 0.000001),
    /exceeds ceiling/,
  );
});

test("SSE parser handles fragmented typed events", async () => {
  async function* chunks() {
    yield 'event: interaction.created\ndata: {"event_type":"interaction.created"}\n\ndata: {"event_';
    yield 'type":"step.delta","delta":{"type":"text","text":"ok"}}\r\n\r\n';
  }

  const events = [];
  for await (const event of parseSse(chunks())) events.push(event);
  assert.deepEqual(events, [
    { event_type: "interaction.created" },
    { event_type: "step.delta", delta: { type: "text", text: "ok" } },
  ]);
});

test("invalid API key errors are normalized as authentication", () => {
  assert.deepEqual(
    normalizeHttpError(400, {
      error: {
        status: "INVALID_ARGUMENT",
        message: "API key not valid",
        details: [{ reason: "API_KEY_INVALID" }],
      },
    }),
    {
      kind: "authentication",
      status: 400,
      code: "API_KEY_INVALID",
      message: "API key not valid",
      retryAfter: undefined,
      retryable: false,
    },
  );
});

test("observed usage maps Gemini interaction tokens", () => {
  const cost = observedCostUsd({
    total_input_tokens: 1_000,
    total_output_tokens: 100,
    total_thought_tokens: 20,
  });
  assert.ok(Math.abs(cost - 0.0012) < Number.EPSILON);
});
