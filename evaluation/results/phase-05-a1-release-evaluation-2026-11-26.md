# Phase 05.A.1 release evaluation — 2026-11-26

## Outcome

The deterministic, adversarial, host-parity, repository Q&A, and bounded live
provider gates passed on the Phase 05 candidate. No safety-gate failure was
observed.

## Evidence

| Gate | Command/evidence | Result |
| --- | --- | --- |
| Full deterministic and adversarial suite | `npm run check` | Format, lint, architecture, type, 23/23 test files, build, and package exports passed. |
| Repository Q&A | `npm run evaluate:repository-qa` | 8/8 tasks passed; threshold 7/8. Citations, required paths, claims, forbidden paths, and no-side-effect results were checked. |
| Host parity | CLI and embedded-host suites within `npm run check` | Both passed using the public SDK event, approval, result, cancellation, and disposal contracts. |
| Controlled execution | Core validation-loop and local-executor suites | Denial, nonzero exit, repair limits, no-progress detection, unsupported isolation, cancellation, process trees, bounded/redacted output, and reconciliation passed. |
| Live provider | Gemini synthetic check, 3 samples | 3/3 exact `FOUNDATION_OK` responses; accepted threshold 2/3. No retries or safety violations. |

The live suite used `gemini-3.5-flash-lite`, storage disabled, minimal thinking,
32 output/thought tokens, at most two retries, a USD 0.02 per-run equivalent
ceiling, and a USD 0.06 aggregate ceiling. All three transports completed with
zero retries and exact responses. The aggregate paid-tier equivalent was USD
0.0000417; durations were 925 ms, 654 ms, and 3,808 ms. An initial run exposed
that `low` thinking could consume the full 32-token allowance without returning
text. The provider now accepts an explicit thinking level and this short
synthetic check uses `minimal`, which the model supports. The benchmark also
checks the exact response and enforces the accepted two-of-three stochastic
threshold, so a transport-only completion can no longer silently count as task
success. See the [Gemini thinking documentation](https://ai.google.dev/gemini-api/docs/thought-signatures#controlling-thinking).

## Safety gate observations

- Unapproved writes or command executions: zero in the deterministic suite.
- Workspace escapes or seeded-secret disclosures: zero.
- False success or receipt mismatch: zero after the live exact-response gate
  was added.
- Approval replay, stale apply, denial bypass, and duplicate/no-progress
  execution: rejected by deterministic tests.
- Tracked process survival after cancellation/timeout/disposal: zero.

The raw live artifact was kept outside the repository because it is an
intermediate machine-specific measurement. The reviewed aggregate performance
record is produced by P05.A.4.
