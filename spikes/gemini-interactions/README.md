# Gemini Interactions API spike

Disposable Phase 00 spike for `P00.B.2`. It uses synthetic prompts only and
validates typed SSE streaming, streamed function arguments, abort-driven
cancellation, HTTP error normalization, terminal usage, documented model
limits, storage control, and a fail-closed cost ceiling.

The spike uses Node's native `fetch` and introduces no production dependency.
It targets `gemini-3.5-flash` through the Gemini Interactions API with
`store: false`.

## Run

```sh
node --test spikes/gemini-interactions/spike.test.mjs
node spikes/gemini-interactions/spike.mjs --preflight
GEMINI_API_KEY=... node spikes/gemini-interactions/spike.mjs
```

The free tier charges no input or output token cost for this model but may use
submitted content to improve Google's products. This spike sends synthetic
content only. The USD 0.02 ceiling is also checked against current standard
paid-tier rates so an account-tier change cannot silently exceed the bound.

Do not commit live output or API keys.

Official documentation checked on 2026-11-16:

- [Gemini Interactions API](https://ai.google.dev/api/interactions-api-v1)
- [Streaming interactions](https://ai.google.dev/gemini-api/docs/streaming)
- [Gemini model documentation](https://aistudio.google.com/docs/models)
- [Gemini pricing](https://aistudio.google.com/docs/pricing)
