# Decision 0004 — First model provider

- Status: Accepted
- Date: 2026-11-16
- Decision ID: D03
- Task: P00.B.2

## Context

The MVP needs one production provider that supports streamed text and tool
requests, cancellation, structured errors, usage evidence, explicit storage
behavior, and sufficient coding context. Provider-specific types and lifecycle
events must remain behind the adapter boundary.

The initial OpenAI Responses candidate passed offline contract checks, but the
credentialed account had no API credits. Google AI Studio provides a free tier
that is sufficient for the synthetic Phase 00 validation. Free-tier submissions
may be used to improve Google's products, so it is not approved for private
repository content.

## Decision

Use the Google Gemini Interactions API as the first production provider
adapter. Pin the initial evaluated model to `gemini-3.5-flash`, with low
thinking, `store: false`, explicit input/output budgets, and the provider model
kept configurable behind the adapter.

This selects the first implementation, not a permanent vendor dependency. AI
provider and model selection are host/runtime configuration. A provider wrapper
implements the common `ProviderAdapter` contract and is solely responsible for
communicating with its vendor API, translating requests, streams, tool calls,
usage, errors, cancellation, and retention controls. Core must not branch on a
provider name or import a provider SDK. Additional wrappers such as OpenAI or a
local runtime can be selected without changing the public assistant API.

`gemini-3.8-flash` remains the preferred evaluation upgrade when capacity is
stable. During the credentialed spike, both `gemini-3.8-flash` and
`gemini-3.6-flash` returned transient `UNAVAILABLE` high-demand errors, while
`gemini-3.5-flash` completed the required checks. Model selection must therefore
remain configuration rather than part of the public SDK contract.

The model metadata endpoint reports a 1,048,576-token input limit and a
65,536-token output limit for `gemini-3.5-flash`. The SDK will enforce much
smaller local budgets. Model capacity is not permission to send an entire
repository.

## Validated adapter findings

| Capability | Gemini surface | Required adapter behavior |
| --- | --- | --- |
| Streaming | Typed Interactions SSE lifecycle, step, delta, and terminal events | Normalize only public semantic events; tolerate unknown provider events; require one terminal outcome |
| Tool requests | Function declarations plus streamed `arguments_delta` events | Accumulate and parse arguments, validate again in core, and never let provider output authorize execution |
| Cancellation | Abort the HTTP request/stream with an `AbortSignal` | Stop consuming promptly, normalize cancellation by signal state, and never retry the cancelled request |
| Errors | HTTP status, provider status/message, and `Retry-After` | Map stable SDK errors, redact sensitive detail, and retry only bounded transient reads/model calls |
| Usage | Terminal interaction usage with input, output, thought, cached, and total tokens | Emit normalized usage as observed; mark cost estimated unless the provider returns authoritative cost |
| Context | Model metadata limits plus request `max_output_tokens` | Enforce smaller local budgets before the request and fail rather than silently dropping repository evidence |
| Retention | Interactions store by default unless disabled | Set `store: false` explicitly for MVP requests and disclose provider processing separately from local retention |

## Credentialed spike evidence

The disposable spike is in `spikes/gemini-interactions/`. It uses only
synthetic input, caps two credentialed requests at 768 total output tokens, and
refuses to run above a USD 0.02 worst-case ceiling. The ceiling uses the higher
published Gemini Flash standard paid-tier rates of USD 0.75 per million input
tokens and USD 3.75 per million output/thought tokens even though the validated
account used the free tier.

On 2026-11-16 the credentialed run verified:

- typed lifecycle, step, function-argument, and terminal SSE events;
- an `inspect_repository` call with `{"path":"src/synthetic.ts"}`;
- terminal usage of 67 input, 20 output, and 35 thought tokens, with an
  estimated paid-tier cost of USD 0.0002565;
- HTTP cancellation through an abort deadline;
- normalized invalid-key authentication behavior;
- `store: false`, a USD 0.00334425 worst-case paid-tier estimate, and the
  USD 0.02 enforced ceiling.

Five deterministic offline tests also cover request bounds, fail-closed
budgeting, fragmented SSE parsing, error normalization, and usage-cost
arithmetic.

## Privacy and deployment constraint

The free tier may use submitted content to improve Google's products. It is
approved only for synthetic fixtures and non-sensitive experiments. Before any
real repository content is sent, the host must use a paid Gemini project where
content is not used for product improvement, or a separately reviewed local
provider. The provider adapter must surface this deployment requirement in
configuration and documentation.

## Rejected or deferred alternatives

- OpenAI Responses remains a viable future adapter, but the available account
  could not complete a credentialed run because its credit balance was
  exhausted.
- Self-hosted Ollama or vLLM remains an option for private/offline use after a
  separate hardware, tool-calling, and packaging evaluation.
- Hosted provider tools are out of scope for the MVP. Repository and command
  tools remain local, injected, and policy-controlled.
- Provider-managed conversation storage is not required. The host/core owns
  session policy; requests set `store: false` unless a later reviewed feature
  explicitly changes that choice.

## Review triggers

Revisit if model availability or pricing changes materially, `store: false`
cannot meet the selected retention posture, tool-call quality misses evaluation
gates, private-code deployment cannot use a paid or local configuration, or
another provider is required by a consumer.

## Sources checked on 2026-11-16

- [Gemini Interactions API](https://ai.google.dev/api/interactions-api-v1)
- [Streaming interactions](https://ai.google.dev/gemini-api/docs/streaming)
- [Gemini thinking controls](https://ai.google.dev/gemini-api/docs/thinking)
- [Gemini models](https://aistudio.google.com/docs/models)
- [Gemini pricing and data-use tiers](https://aistudio.google.com/docs/pricing)
