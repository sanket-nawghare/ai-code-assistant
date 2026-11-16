# Decision 0004 — First model provider

- Status: Provisionally accepted; credentialed spike pending
- Date: 2026-11-16
- Decision ID: D03
- Task: P00.B.2

## Context

The MVP needs one production provider that supports streamed text and tool
requests, cancellation, structured errors, usage evidence, explicit storage
behavior, and sufficient coding context. Provider-specific types and lifecycle
events must remain behind the adapter boundary.

## Provisional decision

Use OpenAI through the Responses API as the first production provider. Start
provider evaluation with `gpt-6.1-sol`, standard service tier, low reasoning for
the bounded Phase 00 spike, `store: false`, strict function schemas, and explicit
input/output limits. The model is selected for complex coding work at lower cost
than the flagship tier; release evaluations may revise the default reasoning
effort or model through configuration without changing public SDK contracts.

Current official documentation reports that `gpt-6.1-sol` supports Responses,
streaming, function calling, structured output, and prompt caching, with a
1,050,000-token context window, 922,000 maximum input, and 128,000 maximum
output. The SDK must still enforce substantially smaller per-run budgets. Model
capacity is not permission to send an entire repository.

## Adapter findings to validate

| Capability | Provider surface | Required adapter behavior |
| --- | --- | --- |
| Streaming | Typed SSE events including lifecycle, text deltas, function-argument deltas, completion, failure, and error | Normalize only public semantic events; tolerate unknown provider events; require one terminal outcome |
| Tool requests | Strict JSON-schema function tools and function-call items | Accumulate/parse arguments, validate again in core, and never let provider output authorize execution |
| Cancellation | Abort the HTTP request/stream with an `AbortSignal` | Stop consuming promptly, map local abort to cancellation, and never retry the cancelled request |
| Errors | HTTP status plus provider error type/code/message and `Retry-After` | Map stable SDK errors, redact sensitive detail, and retry only bounded transient reads/model calls |
| Usage | Terminal response usage with input, cached input, and output tokens | Emit normalized usage as observed; mark cost estimated unless provider returns authoritative cost |
| Context | Documented model maxima plus request `max_output_tokens`; disabled truncation fails on overflow | Enforce smaller local budgets before the request and fail rather than silently dropping repository evidence |
| Retention | Responses support `store`; default API behavior can retain when omitted | Set `store: false` explicitly for MVP requests and disclose provider processing separately from local retention |

## Spike and cost ceiling

The disposable spike is in `spikes/openai-responses/`. It uses only synthetic
input, caps two credentialed requests at 768 total output tokens, and refuses to
run above a USD 0.02 worst-case ceiling using the documented standard rates of
USD 2 per million input tokens, USD 0.10 per million cached input tokens, and
USD 10 per million output tokens. Pricing is dated evidence, not a library
constant; production reporting must accept configured/current pricing or report
tokens without inventing cost.

Offline tests cover SSE fragmentation, strict request construction, fail-closed
budgeting, usage-cost arithmetic, and error normalization. A live invalid-key
request covers the authentication failure shape. The decision becomes accepted
only after a project-scoped credential verifies tool streaming, terminal usage,
and abort cancellation within the ceiling.

## Rejected or deferred alternatives

- Chat Completions is not the first integration because current tool calling for
  this model requires Responses and Responses provides typed stream events.
- Hosted tools are out of scope for the MVP provider adapter. Repository and
  command tools remain local, injected, and policy-controlled.
- Provider-managed conversation storage is not required. The host/core owns
  session policy; provider requests are stateless unless a later reviewed
  feature explicitly changes that choice.
- Additional providers wait for measured demand after the MVP.

## Review triggers

Revisit if the credentialed spike fails, model availability or pricing changes
materially, `store: false` cannot meet the selected retention posture, tool-call
quality misses evaluation gates, or another provider is required by a consumer.

## Sources checked on 2026-11-16

- [GPT-6.1 Sol model](https://developers.openai.com/api/docs/models/gpt-6.1-sol)
- [Model selection](https://developers.openai.com/api/docs/guides/model-selection)
- [Streaming Responses](https://developers.openai.com/api/docs/guides/streaming-responses)
- [Function calling](https://developers.openai.com/api/docs/guides/function-calling#streaming)
- [Error codes](https://developers.openai.com/api/docs/guides/error-codes)
- [Responses API reference](https://developers.openai.com/api/reference/resources/responses)
