import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_COST_CEILING_USD,
  assertWithinCostCeiling,
  buildRequests,
  normalizeHttpError,
  normalizeStreamError,
  observedCostUsd,
  parseSse,
} from "./spike.mjs";

test("requests are bounded, strict, streamed, and not stored", () => {
  const requests = buildRequests();
  const maximum = assertWithinCostCeiling(requests, DEFAULT_COST_CEILING_USD);

  assert.ok(maximum > 0 && maximum < DEFAULT_COST_CEILING_USD);
  assert.equal(requests.tool.store, false);
  assert.equal(requests.tool.stream, true);
  assert.equal(requests.tool.tools[0].strict, true);
  assert.equal(requests.tool.tools[0].parameters.additionalProperties, false);
  assert.equal(requests.cancellation.store, false);
  assert.ok(requests.tool.max_output_tokens <= 256);
  assert.ok(requests.cancellation.max_output_tokens <= 512);
});

test("cost ceiling fails closed", () => {
  assert.throws(
    () => assertWithinCostCeiling(buildRequests(), 0.000001),
    /exceeds ceiling/,
  );
});

test("SSE parser handles fragmented typed events", async () => {
  async function* chunks() {
    yield 'data: {"type":"response.created"}\n\ndata: {"type":"response.output_';
    yield 'text.delta","delta":"ok"}\r\n\r\n';
    yield "data: [DONE]\n\n";
  }

  const events = [];
  for await (const event of parseSse(chunks())) events.push(event);
  assert.deepEqual(events, [
    { type: "response.created" },
    { type: "response.output_text.delta", delta: "ok" },
  ]);
});

test("provider HTTP errors are normalized without secret-bearing fields", () => {
  const headers = new Headers({ "retry-after": "3" });
  assert.deepEqual(
    normalizeHttpError(
      429,
      { error: { code: "rate_limit_exceeded", message: "Slow down" } },
      headers,
    ),
    {
      kind: "rate_limit",
      status: 429,
      code: "rate_limit_exceeded",
      message: "Slow down",
      retryAfter: "3",
      retryable: true,
    },
  );
});

test("stream errors preserve safe diagnostics", () => {
  assert.deepEqual(
    normalizeStreamError({
      type: "error",
      code: "invalid_request_error",
      message: "Unsupported request field",
      param: "example",
      sequence_number: 3,
    }),
    {
      kind: "provider_stream_error",
      code: "invalid_request_error",
      message: "Unsupported request field",
      param: "example",
      retryable: false,
    },
  );
});

test("observed usage separates cached and uncached input", () => {
  const cost = observedCostUsd({
    input_tokens: 1_000,
    input_tokens_details: { cached_tokens: 400 },
    output_tokens: 100,
  });
  assert.equal(cost, 0.00224);
});
