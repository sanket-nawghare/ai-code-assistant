# OpenAI Responses API spike

Disposable Phase 00 spike for `P00.B.2`. It uses synthetic prompts only and
validates the minimum provider-adapter assumptions: typed SSE streaming, strict
function calls, abort-driven cancellation, HTTP error normalization, terminal
usage, documented model limits, storage control, and a preflight cost ceiling.

The spike uses Node's native `fetch` so it does not establish a production SDK
dependency. Phase 01 may adopt the official OpenAI JavaScript SDK behind the
same provider boundary after package bootstrap.

## Safe checks without credentials

```sh
node --test spikes/openai-responses/spike.test.mjs
node spikes/openai-responses/spike.mjs --preflight
node spikes/openai-responses/spike.mjs --auth-error-only
```

The last command makes one request with an intentionally invalid placeholder
key and must receive a normalized authentication error. It sends no repository
content and cannot produce billable model output.

## Credentialed spike

Supply a project-scoped key through the environment, never a command argument or
committed file:

```sh
OPENAI_API_KEY=... node spikes/openai-responses/spike.mjs
```

The default ceiling is USD 0.02 across the bounded tool-stream and cancellation
requests. Override it only deliberately:

```sh
OPENAI_SPIKE_COST_CEILING_USD=0.02 OPENAI_API_KEY=... \
  node spikes/openai-responses/spike.mjs
```

The program rejects the run before network access if its worst-case estimate
exceeds the ceiling. Output contains event-type summaries, synthetic tool
arguments, usage, estimated observed cost, cancellation state, and normalized
errors. It does not print credentials, raw authorization headers, hidden
reasoning, or repository content. Do not commit live output because response
identifiers and account-specific errors are operational evidence.

## Expected evidence

- Preflight names `gpt-6.1-sol`, `store: false`, model limits, total maximum
  output tokens, worst-case cost, and the ceiling.
- Streaming includes typed lifecycle/function-argument events and terminates
  with a strict `inspect_repository` call for `src/synthetic.ts`.
- The completed response contains input/output usage and a calculated cost.
- Cancellation aborts the HTTP stream after the first text delta or 1.5-second
  deadline.
- Invalid credentials normalize to `authentication`; retryable HTTP failures
  preserve status, provider code, and `Retry-After` without leaking a key.

Official documentation checked on 2026-11-16:

- [Streaming Responses](https://developers.openai.com/api/docs/guides/streaming-responses)
- [Streaming function calls](https://developers.openai.com/api/docs/guides/function-calling#streaming)
- [GPT-6.1 Sol model](https://developers.openai.com/api/docs/models/gpt-6.1-sol)
- [API error codes](https://developers.openai.com/api/docs/guides/error-codes)
- [Responses API reference](https://developers.openai.com/api/reference/resources/responses)
