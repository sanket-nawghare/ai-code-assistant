# Delivery process, decisions, and risks

## Work item convention

Task IDs use `P<phase>.<subphase>.<item>`. Each implementation issue should include the outcome, inputs/dependencies, affected package, acceptance checks, and evidence. Split a task further if it cannot be reviewed independently; avoid a single issue for an entire phase.

For each phase, assign an owner, estimate after its entry conditions are met, and record its status here. Suggested states: not started, in progress, blocked, in review, complete. Record the blocker and next action rather than hiding incomplete work behind a checked box.

| Phase | Status | Owner | Exit evidence |
| --- | --- | --- | --- |
| 00 | Complete | Primary developer | 00.A, 00.B, and 00.C completed and reviewed; all Phase 00 task evidence is linked from the [phase plan](./phases/00-discovery-and-contracts.md) |
| 01 | Complete | Primary developer | 01.A, 01.B, and 01.C reviewed and merged to `dev`; full checks, frozen install, public CLI/embedded host smoke tests, and the [foundation baseline](../evaluation/baselines/phase-01-foundation-2026-11-19.md) pass |
| 02 | In review | Primary developer | 02.A workspace access, 02.B context selection, and 02.C read-only workflow complete; 8/8 deterministic repository Q&A tasks pass; 02.C awaiting review |
| 03 | Not started | Unassigned | Pending |
| 04 | Not started | Unassigned | Pending |
| 05 | Not started | Unassigned | Pending |
| 06 | Not started | Unassigned | Pending |
| 07 | Not started | Unassigned | Pending |
| 08 | Optional / not scheduled | Unassigned | Pending product decision |
| 09 | Planned / not started | Unassigned | Pending personalization gates |
| 10 | Planned / not started | Unassigned | Pending workflow stage gates |

## Definition of done

- Acceptance behavior is implemented and verified with checks appropriate to the risk.
- Public contracts and examples reflect the behavior; host-specific behavior stays outside core.
- Errors, cancellation, resource limits, and cleanup are handled for the new capability.
- Security tests cover new trust boundaries or side effects.
- No unrelated files or user changes are overwritten; secrets and generated local state are excluded from version control.
- Task and phase status link to verification evidence; known limitations are recorded.

Keep changes small: contracts and deterministic tests, implementation, then host presentation. Do not build later-phase infrastructure before its dependency gates pass. Commit and release policy should be established when the repository is bootstrapped.

## Decision register

| ID | Decision | Current position | Resolve by |
| --- | --- | --- | --- |
| D01 | Product shape | Accepted: host-neutral SDK, thin CLI first, editor-compatible contracts; editor UI remains deferred | Established; [ADR 0002](../docs/decisions/0002-mvp-product-boundary.md) |
| D02 | Language/runtime/package tooling | Accepted: Node 24 baseline, TypeScript 7, pnpm 12 workspaces, ESM/NodeNext packages, explicit exports | P00; [ADR 0003](../docs/decisions/0003-runtime-and-package-tooling.md) |
| D03 | First model provider and model | Accepted: Gemini Interactions API with configurable model, initially validated on `gemini-3.5-flash`, low thinking, and `store: false`; free tier restricted to synthetic/non-sensitive input | P00; [ADR 0004](../docs/decisions/0004-first-model-provider.md) |
| D04 | Initial operating systems | Accepted: Ubuntu 24.04 LTS x86-64 is the first verified target; other platforms require the Phase 05 platform suite | P00; [ADR 0001](../docs/decisions/0001-initial-repository-and-platform-support.md) |
| D05 | Initial repositories/languages | Accepted: TypeScript/JavaScript in one local Git worktree, evaluated from 1–10,000 eligible files and up to 100 MiB | P00; [ADR 0001](../docs/decisions/0001-initial-repository-and-platform-support.md) |
| D06 | Execution isolation | Accepted: Bubblewrap namespaces, disposable workspace overlay, no network, cleared environment, bounded process tree; no unsandboxed fallback | P00 design, P04 implementation; [ADR 0008](../docs/decisions/0008-initial-command-isolation.md) |
| D07 | Persistence | Accepted: ephemeral library default; future local durability uses checksummed, append-only per-session JSON Lines with fail-closed recovery and no authority restoration | P01; [ADR 0010](../docs/decisions/0010-local-durable-session-format.md) |
| D08 | Distribution and license | Accepted intent: internal fixed-version `0.x` packages first; explicit ESM exports; Apache-2.0 for reviewed public release | P00 intent, P05 final; [ADR 0005](../docs/decisions/0005-packaging-versioning-and-distribution.md) |
| D09 | Security defaults, telemetry, and retention | Accepted: canonical workspace boundary, layered exclusions, disclosed provider tier, read-only/ephemeral defaults, telemetry off | P00; [ADR 0007](../docs/decisions/0007-workspace-access-and-default-security-policy.md) |
| D10 | Additional providers, indexing, hosting | Deferred until measured demand and a completed MVP | P07/P08; [ADR 0002](../docs/decisions/0002-mvp-product-boundary.md) |
| D11 | Feedback and user preferences | Boundary accepted: stable immutable targets, explicit memory first, scoped provenance, inspect/edit/forget; behavior deferred | P00 boundary; P09 behavior; [ADR 0006](../docs/decisions/0006-future-extension-boundaries.md) |
| D12 | Orchestration framework | Boundary accepted: native replaceable driver first; LangGraph remains a Phase 10.B candidate behind contract tests | P00 boundary; P10.B spike; [ADR 0006](../docs/decisions/0006-future-extension-boundaries.md) |
| D13 | Skill graph and visual editor | Boundary accepted: portable typed definitions, headless execution, presentation metadata separate from runtime | P07.C contracts; P10 implementation; [ADR 0006](../docs/decisions/0006-future-extension-boundaries.md) |
| D14 | Quality and budget gates | Accepted: fixed MVP correctness/safety thresholds; Phase 01 baseline protocol freezes numeric latency, memory, token, and cost budgets before Phase 02 | P00 thresholds, P01 baseline; [ADR 0009](../docs/decisions/0009-quality-gates-and-budget-baseline.md) |

Record accepted decisions in `docs/decisions/` during implementation, with context, options, decision, tradeoffs, and review trigger. Check current official documentation when selecting actual dependency versions, model features, or publishing integrations; this roadmap does not assert current vendor capabilities or prices.

## Risk register

| Risk | Impact | Mitigation / decision trigger |
| --- | --- | --- |
| Core becomes coupled to CLI | Editor integration requires rewrite | Public API-only embedded host test from Phase 01 |
| Model changes behavior or fails | Unreliable tool calls and results | Provider normalization, strict schemas, bounded retries, reproducible evaluations |
| Poor context selection | Confident but incorrect changes | Source references, task fixtures, lexical baseline before indexing |
| Approval has a time-of-check/time-of-use gap | Wrong content or command executed | Immutable digests, content versions, access-time rechecks, workspace write guard |
| Project command executes malicious code | Host data or network exposed | Real execution boundary, least environment access, explicit unsupported-mode failures |
| Recovery overwrites newer changes | User work lost | Journal plus version-aware reconciliation; report manual recovery when necessary |
| Streaming overwhelms host | Memory growth or lost approvals | Bounded queues, output truncation, terminal/approval event guarantees |
| OS/editor differences arrive late | Packaging or cancellation fails | Runtime spike and fake editor host early, installation checks before release |
| Feature scope grows too quickly | No stable usable release | MVP gate before extension polish, indexing, hosted services, or multi-agent work |
| Feedback creates the wrong durable rule | Assistant repeatedly ignores actual intent | Explicit/task-only distinction, scoped evidence, candidate review, inspect/edit/forget controls |
| Framework or canvas shapes the SDK | Hosts become coupled to one implementation | Portable workflow definition and optional runtime/editor adapters |
| Workflow resume repeats an effect | Duplicate patches or commands | Pinned versions, durable receipts, reconciliation, and interruption tests at effect boundaries |

## First implementation slice

Complete Phase 00 decisions and produce a tiny vertical slice: an external sample imports the SDK, starts a request using a fake provider, receives ordered events, cancels a run, and obtains a terminal result. The CLI wraps that same API. This proves the library boundary before repository edits or real command execution exist.
