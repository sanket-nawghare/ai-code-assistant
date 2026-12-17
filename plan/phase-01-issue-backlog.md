# Phase 01 issue backlog — library foundation

This backlog turns [Phase 01](./phases/01-library-foundation.md) into dependency-ordered, independently reviewable issues.

## Planning basis

- Capacity assumption: one primary developer, with no parallel implementation capacity. `Primary developer` is the accountable owner role until a named roster is provided.
- Review assumption: the project reviewer reviews each subphase before the next subphase is merged or started.
- An estimate is a focused engineering day and includes implementation, deterministic tests, task documentation, and review fixes. It excludes time waiting for review, provider outages, and later-phase scope.
- The point estimate is **24.5 focused days**. Keep a 20% uncertainty allowance, for a working plan of **30 focused days**. Re-estimate after `01.A` establishes the toolchain and after `01.C.1` validates the live adapter.
- Work is sequential at the assumed capacity. Dependencies describe technical readiness, not permission to bypass a subphase review.

## Branch and review boundaries

Create `phase/01-library-foundation` from `dev` only after Phase 00 is reviewed and merged. Create `phase/01-a-bootstrap`, `phase/01-b-lifecycle`, and `phase/01-c-provider-host` from that phase branch. Commit every task ID separately and stop after each subphase for review.

## Reviewable issues

| Issue | Outcome and affected area | Depends on | Owner | Estimate | Acceptance evidence |
| --- | --- | --- | --- | --- | --- |
| `P01.A.1` | Create the pnpm workspace with core, Gemini adapter, CLI, and embedded example packages. | Phase 00 gate | Primary developer | 1.0 d | Clean install succeeds; package manifests and workspace discovery are tested. |
| `P01.A.2` | Add the shared format, lint, type-check, build, and deterministic test workflow. | `P01.A.1` | Primary developer | 1.0 d | One documented local command runs every required check successfully. |
| `P01.A.3` | Add the lockfile, credential/state exclusions, and CI required checks. | `P01.A.2` | Primary developer | 1.0 d | Clean locked install and all checks pass in CI; an ignore audit finds no tracked secrets or local state. |
| `P01.A.4` | Define package exports and enforce core-to-host/provider dependency direction. | `P01.A.1`, `P01.A.2` | Primary developer | 1.5 d | Export/import smoke tests pass; an architecture test rejects forbidden imports. |
| `P01.B.1` | Implement assistant, session, and single-active-run lifecycle with validated configuration and cleanup. | `P01.A.4` | Primary developer | 2.0 d | Lifecycle tests cover creation, invalid configuration, concurrency rejection, completion, and cleanup. |
| `P01.B.2` | Implement ordered typed events, terminal results, structured errors, and bounded delivery. | `P01.B.1` | Primary developer | 2.0 d | Tests prove ordering, bounded buffering, exactly one terminal result, and documented error mapping. |
| `P01.B.3` | Add cancellation, disposal, run budgets, and deterministic fake-provider fixtures. | `P01.B.1`, `P01.B.2` | Primary developer | 2.0 d | Success, failure, slow-stream, cancellation, disposal, and exhausted-budget fixtures pass without leaked work. |
| `P01.B.4` | Add an approval state-machine skeleton for simulated operations. | `P01.B.1`, `P01.B.2` | Primary developer | 1.5 d | State tests cover approval, denial, expiry, cancellation, and duplicate or stale responses. |
| `P01.B.5` | Add optional store interfaces and an ephemeral implementation; resolve durable-format requirements without implementing saved sessions. | `P01.B.1` | Primary developer | 1.5 d | Contract tests pass for the ephemeral store; the persistence decision and recovery requirements are recorded. |
| `P01.C.1` | Implement the Gemini provider behind the provider-neutral wrapper. | `P01.A.4`, `P01.B.2`, `P01.B.3` | Primary developer | 2.5 d | Adapter contract tests normalize streams, tool-call fragments, cancellation, errors, and available usage data. |
| `P01.C.2` | Add capability checks, bounded transient retries, and provider-boundary redaction. | `P01.C.1` | Primary developer | 1.5 d | Tests reject unsupported capabilities, bound retries, and prove credentials/vendor response objects do not enter public events. |
| `P01.C.3` | Build the thin CLI with configuration loading, host-injected credentials, event rendering, interrupts, JSON output, and stable exits. | `P01.B.3`, `P01.C.1`, `P01.C.2` | Primary developer | 2.0 d | CLI integration tests cover success, authentication failure, timeout, cancellation, JSON schema, and exit statuses without logging secrets. |
| `P01.C.4` | Build the non-terminal embedded host using public exports and asynchronous simulated approvals. | `P01.A.4`, `P01.B.4` | Primary developer | 1.5 d | The example runs without stdin/stdout coupling or private imports and completes an asynchronous approval flow. |
| `P01.C.5` | Publish lifecycle/API guidance and complete lifecycle resilience tests. | `P01.B.3`, `P01.B.4`, `P01.B.5`, `P01.C.2`, `P01.C.3`, `P01.C.4` | Primary developer | 2.0 d | Documentation examples compile; tests cover errors, cancellation, disposal, slow consumers, and host disconnects. |
| `P01.C.6` | Measure and freeze initial performance, usage, and cost budgets using the accepted baseline protocol. | `P01.C.3`, `P01.C.4`, `P01.C.5` | Primary developer | 1.5 d | A dated baseline artifact records environment and samples; numeric budgets are accepted before Phase 02. |

## Scheduling checkpoints

- `01.A` — 4.5 focused days, then review the workspace, dependency boundaries, and contributor checks.
- `01.B` — 9.0 focused days, then review public lifecycle behavior entirely against the fake provider.
- `01.C` — 11.0 focused days, then review both hosts, the live synthetic provider check, and the frozen baseline.

The critical path is `A.1 → A.2 → A.4 → B.1 → B.2 → B.3 → C.1 → C.2 → C.3 → C.5 → C.6`. Provider credentials are required only for the bounded live synthetic checks; all required CI behavior remains deterministic and credential-free.
