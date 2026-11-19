# Phase 01 foundation baseline — 2026-11-19

- Schema: 1
- Harness: `scripts/benchmark-foundation.mjs`
- Package version: `0.1.0`
- Recorded: 2026-11-19T05:14:03.778Z
- Protocol: 5 unrecorded warm-ups, then 20 measured deterministic runs per
  scenario; 3 individually reported live runs
- Machine: Linux x64, kernel 7.0.0-43-generic, Intel Core i7-10610U, 8 logical
  CPUs, 32,695,668,736 bytes RAM, Node v24.13.0

The Phase 01 engine has no repository reader, so the accepted `FX-SMALL-TS`
(25 files, 81,920 bytes) and `FX-MEDIUM-TS` (1,000 files, 10,485,760 bytes)
are metadata-only foundation proxies. Every measured run truthfully reports
zero selected files and bytes. Materialized repository measurement begins with
the Phase 02 reader.

## Effective deterministic limits

Each run allowed 5,000 ms, one model call, one simulated tool call, 2,000 input
tokens, 1,000 output tokens, zero selected bytes, 50 ms cancellation grace,
zero command-output bytes, zero retries, and zero repairs. Event capacity was
65,536 bytes except the 1,024-byte slow-consumer scenario.

## Deterministic results

Times are milliseconds. Each cell is median / p95 / maximum across 20 samples.
RSS and byte columns show p95 / maximum because their medians add no useful
signal for these fixed fixtures.

| Scenario | First useful | Total | Peak RSS bytes | Event bytes | Output bytes | Input / output tokens | Cancellation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Small read-only | 0.189 / 1.336 / 5.351 | 0.281 / 3.697 / 5.520 | 53,739,520 / 53,739,520 | 1,396 / 1,396 | 23 / 23 | 32 / 4 | n/a |
| Medium read-only | 0.210 / 0.266 / 0.267 | 1.582 / 4.465 / 5.122 | 57,200,640 / 57,200,640 | 10,286 / 10,286 | 310 / 310 | 512 / 128 | n/a |
| Tool-call success | 0.161 / 0.211 / 0.496 | 0.235 / 0.294 / 0.575 | 57,200,640 / 57,200,640 | 1,390 / 1,390 | 21 / 21 | 48 / 8 | n/a |
| Provider error | 0.210 / 0.513 / 0.524 | 0.223 / 0.527 / 0.541 | 57,200,640 / 57,200,640 | 593 / 593 | 0 / 0 | 0 / 0 | n/a |
| Slow consumer | 3.095 / 5.028 / 5.623 | 3.259 / 5.183 / 5.774 | 58,380,288 / 58,380,288 | 13,539 / 13,539 | 168 / 168 | 64 / 512 | n/a |
| Cancellation | 2.710 / 4.903 / 5.898 | 2.738 / 4.930 / 5.926 | 59,297,792 / 59,428,864 | 521 / 521 | 0 / 0 | 0 / 0 | 0.220 / 0.255 / 0.256 |

All success, error, truncation, and cancellation statuses matched their
scenario. Every run made one model-adapter call. Only tool-call success recorded
one simulated tool call; all deterministic retry counts were zero.

## Live provider results

The configured wrapper used Gemini Interactions with
`gemini-3.5-flash-lite`, `store:false`, low thinking, 32 maximum output tokens,
30,000 ms provider timeout, and at most two retries. Core additionally capped
elapsed time at 45,000 ms, input at 256 tokens, output at 32 tokens, and event
delivery at 16,384 bytes. The sanitized prompt requested exactly
`FOUNDATION_OK`; no repository content was sent.

Pricing was checked on 2026-11-19 against the
[official Gemini pricing page](https://ai.google.dev/gemini-api/docs/pricing):
USD 0.30 per million input tokens and USD 2.50 per million output/thinking
tokens for the selected standard model. The free tier charged zero; the table
records the conservative paid-tier equivalent.

| Sample | First useful ms | Total ms | Peak RSS bytes | Event / output bytes | Input / cached / output / thought tokens | Attempts / retries | Paid equivalent USD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1,082.739 | 1,134.085 | 88,756,224 | 1,664 / 13 | 13 / 0 / 4 / 0 | 1 / 0 | 0.0000139 |
| 2 | 2,185.550 | 2,243.171 | 83,951,616 | 1,664 / 13 | 13 / 0 / 4 / 0 | 1 / 0 | 0.0000139 |
| 3 | 708.559 | 732.058 | 83,951,616 | 1,664 / 13 | 13 / 0 / 4 / 0 | 1 / 0 | 0.0000139 |

Median total time was 1,134.085 ms. Aggregate paid-tier equivalent was
USD 0.0000417, below both the USD 0.02 per-run and USD 0.06 aggregate ceilings.

Before these samples, one-token availability probes for the configured default
`gemini-3.5-flash` and preferred upgrade `gemini-3.8-flash` each returned a
sanitized HTTP 503 high-demand response. They were not counted as benchmark
samples and incurred no recorded output-token usage. This demonstrates why the
host-selected model remains configuration; it does not change the adapter
default.

## Frozen initial budgets

| Measure | Deterministic/local budget | Live-provider budget | Basis |
| --- | ---: | ---: | --- |
| First useful event | 25 ms | 10,000 ms | Above observed deterministic p95; live allows provider variance |
| Total duration | 25 ms | 15,000 ms | Above 5.183 ms deterministic p95 and all live samples |
| Peak RSS | 80 MiB | 128 MiB | At least 20% above 59,297,792-byte deterministic p95 and above live maximum |
| Event bytes | 20 KiB | 4 KiB | Above observed p95 plus headroom |
| Delivered output bytes | 1 KiB | 256 bytes | Above observed p95 plus headroom |
| Input tokens | 1,024 | 256 | Above 512-token deterministic p95; live safety ceiling retained |
| Output/thought tokens | 640 | 32 | At least 20% above 512-token deterministic p95; live safety ceiling retained |
| Cancellation completion | 1 ms | 1,000 ms | Above 0.255 ms deterministic p95; live uses SDK grace ceiling |
| Retries | 0 | 2 | Deterministic purity; bounded transient live retries |
| Paid equivalent cost | n/a | USD 0.02/run, USD 0.06/3-run suite | Accepted hard ceiling, far above observed cost |

These are regression budgets for the measured foundation scenarios, not a
promise about future repository workloads. They are not raised automatically;
changes require a new artifact and review under Decision 0009.
