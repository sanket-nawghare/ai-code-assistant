# Phase 05.A.4 performance and usage budgets — 2026-11-30

The Phase 01 frozen budgets were checked without changing their ceilings. Five
warm-ups preceded 20 measured samples for every deterministic scenario.

| Scenario | Duration p95 | Peak RSS p95 | Event bytes p95 | Input/output tokens p95 | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| Small read-only | 0.25 ms | 51.7 MiB | 1,748 | 32 / 4 | Pass |
| Medium read-only | 0.52 ms | 54.6 MiB | 10,639 | 512 / 128 | Pass |
| Tool call | 0.14 ms | 54.7 MiB | 1,558 | 48 / 8 | Pass |
| Provider error | 0.14 ms | 54.7 MiB | 943 | 0 / 0 | Pass |
| Slow consumer | 1.31 ms | 55.3 MiB | 13,891 | 64 / 512 | Pass |
| Cancellation | 2.55 ms | 56.3 MiB | 878 | 0 / 0 | Pass |

Cancellation completed in 0.154 ms at p95 against its separate 1 ms ceiling.
Every deterministic sample used zero retries. Repository Q&A also passed 8/8
tasks against the 7/8 gate, demonstrating that bounded context selection still
meets the grounding threshold.

The explicit live Gemini release check ran three sanitized samples with exact
output validation. All 3 passed with zero retries; durations were 925 ms,
654 ms, and 3,808 ms. Aggregate paid-tier-equivalent cost was USD 0.0000417,
well below the USD 0.06 suite ceiling. No significant regression or budget
increase was required.

Run `node scripts/check-benchmark-budgets.mjs <artifact.json>` to enforce the
frozen deterministic ceilings against a benchmark artifact.
