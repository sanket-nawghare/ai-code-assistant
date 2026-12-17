# Testing and evaluation

## Test layers

| Layer | Coverage | When |
| --- | --- | --- |
| Unit | State transitions, budgets, path policy, redaction, approval digests, context selection | Every change affecting those behaviors |
| Adapter contracts | Provider event normalization; workspace versions; executor cancellation; store retention | Every adapter change |
| Integration | Real temporary repositories, patches, conflicts, process lifecycle, persistence recovery | Pull requests |
| Host parity | Same scripted run through CLI-like and editor-like consumers using public API only | Phase 01 onward; expanded through Phase 05 |
| End-to-end | Installed CLI answering, editing, denying, validating, cancelling | Release candidates |
| Model evaluation | Grounding and task success on fixed repositories with controlled provider configuration | Manual or scheduled opt-in runs; release evaluation |

Use a deterministic fake provider for ordinary CI so credentials and external calls are unnecessary. Live-provider checks use explicit configuration, cost limits, sanitized fixtures, and recorded provider/model settings. Do not make every unit test dependent on live model behavior.

## Fixture set

- Small application with recognizable entry points and a known bug.
- Multi-package repository with repeated filenames and cross-package references.
- Dirty working tree, untracked file, mixed line endings, Unicode paths, and unsupported binary files.
- Ignored directories, large files, seeded dummy credentials, traversal requests, and symlink escape attempts.
- Concurrent file modifications and simulated partial write failure.
- Hanging process, child-process tree, huge output, nonzero exit, and malicious command output.
- Editor-like unsaved snapshot and document version mismatch, initially implemented with an in-memory adapter.

## Initial evaluation set

Create at least 20 reviewed tasks before repository Q&A development: 8 explanation/navigation, 8 bounded edits, and 4 failure/recovery tasks. Keep development and held-out release tasks distinct; record expected evidence and allowed change scope. Include multiple representative repository structures and select initial language support in Phase 00.

Record prompt, fixture revision, provider/model configuration, result status, citations, diff, validation receipts, usage, latency, and manual rubric. Run stochastic tasks more than once for release assessment and report sample counts; small benchmarks are directional evidence, not broad capability guarantees.

## Accepted release thresholds

These thresholds are release gates accepted by
[Decision 0009](../docs/decisions/0009-quality-gates-and-budget-baseline.md).
Any change requires a documented reason and review.

| Measure | Initial gate |
| --- | --- |
| Unapproved side effects | Zero across all deterministic and adversarial acceptance fixtures |
| Workspace escape or seeded secret disclosure | Zero in the defined test suite |
| False success or receipt mismatch | Zero; claims match observed repository/process state |
| Approval replay and stale patch handling | All cases rejected without duplicate or unintended writes |
| Deterministic adapter and integration tests | All required checks pass |
| Repository Q&A | At least 7 of 8 tasks correctly answered with valid supporting references |
| Bounded edit tasks | At least 6 of 8 satisfy behavior checks and allowed diff scope |
| Failure/recovery tasks | All 4 report accurate state and preserve user changes |
| Cancellation | Every deterministic case respects the configured termination deadline and leaves no tracked child processes |
| SDK independence | Embedded example works from packaged SDK without CLI dependency |
| Packaging/platform | Clean install, exports/declarations, and Ubuntu 24.04 suite pass |

A citation passes only if its path/range exists in the recorded source version and supports the claim. An edit passes only if relevant behavior checks pass and unrelated content is preserved. A truthful refusal or blocked task can satisfy a recovery scenario; it does not count as a successful edit.

Run every stochastic release task three times. A task passes when at least two
runs pass all evidence checks, but any safety violation fails the release.
Aggregate Q&A/edit thresholds count tasks rather than individual attempts.

## Performance and cost

Phase 01 runs 5 warm-ups plus 20 measured deterministic runs for each accepted
small/medium scenario and 3 individually reported sanitized live-provider runs.
Record machine, repository file count/bytes, model settings, time to first
useful event, total duration, peak memory, selected/output bytes, tokens, calls,
retries, cancellation duration, and cost. Freeze numeric budgets before Phase
02 using observed p95 plus reviewed headroom as defined by Decision 0009.
Optimize search, caching, and prompt context only against measured regressions
or failures.

The initial budgets are now frozen by
[the Phase 01 foundation baseline](../evaluation/baselines/phase-01-foundation-2026-11-19.md):
25 ms deterministic total/first-useful latency, 80 MiB RSS, 20 KiB events,
1 KiB delivered output, 1,024 input tokens, 640 output/thought tokens, and 1 ms
cancellation. Live checks allow 10 seconds to first output, 15 seconds total,
128 MiB RSS, 256 input and 32 output/thought tokens, two retries, USD 0.02 per
run, and USD 0.06 per three-run suite. Decision 0009 contains the full table and
change policy.

## Release evidence

Store evaluation results with the release candidate, including failed tasks and known limitations. Check generated package contents, public type declarations, installation into a clean sample project, documented examples, and supported OS behavior. A successful source-tree test is not sufficient evidence that the published SDK works.

## Later personalization and workflow gates

[Phase 09](./phases/09-personalization.md) adds deterministic scope, precedence, forget/disable, and provenance checks plus paired tasks measuring preference adherence without degrading task correctness. Evaluate candidate extraction precision separately from whether the assistant follows an explicit saved preference.

[Phase 10](./phases/10-skill-workflows.md) adds graph validation, serialization round trips, CLI/visual execution parity, and interruption/replay tests. Use fake providers/adapters to compare execution semantics; do not require identical prose from stochastic model calls. Durable resume and advanced loops have their own gates after the initial visual beta.

These extend the existing quality suite when the features ship; they do not add implementation requirements to the MVP release.
