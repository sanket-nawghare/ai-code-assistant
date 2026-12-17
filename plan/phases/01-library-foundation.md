# Phase 01 — Library foundation and thin CLI

Outcome: a reusable engine that runs through a public API, with the CLI as one consumer.  
Dependencies: Phase 00 exit gate.  
Deliverables: repository tooling, core SDK, fake and real provider adapters, example consumer, minimal CLI.
Delivery plan: [dependency-ordered issue backlog, ownership, and estimates](../phase-01-issue-backlog.md).

## 01.A — Bootstrap packages and checks

- [x] **P01.A.1:** Create the package workspace from [architecture](../architecture.md), starting only with core, selected provider, CLI, and example host. Add other adapter packages when needed. Evidence: workspace layout tests and pnpm 12 clean-install/workspace discovery checks.
- [x] **P01.A.2:** Configure formatting, linting, type checking, build, and deterministic test commands with one documented contributor workflow. Evidence: `corepack pnpm check` passes formatting, linting, strict project type checks, deterministic tests, and build.
- [x] **P01.A.3:** Add CI for required checks and a lockfile; ignore credentials, session state, build output, and local caches. Evidence: the frozen pnpm 12 install and full required-check workflow pass locally; CI covers Node 24 and 26 on Ubuntu 24.04.
- [x] **P01.A.4:** Define public exports and enforce dependency direction so core cannot import CLI/editor code or provider SDK public types. Evidence: built root-export smoke checks pass, and the architecture test proves forbidden core imports are rejected.

## 01.B — Implement lifecycle and events

- [x] **P01.B.1:** Implement assistant/session/run creation, validated configuration, one active run per session, and deterministic cleanup. Evidence: lifecycle tests cover side-effect-free construction, validation, delayed run start, overlap rejection, session close, and idempotent assistant disposal.
- [x] **P01.B.2:** Implement ordered typed events, terminal results, structured errors, and bounded event delivery. Evidence: event tests verify contiguous ordering, one matching terminal event/result, single-consumer enforcement, structured failures, and slow-consumer truncation without blocking completion.
- [x] **P01.B.3:** Implement cancellation, disposal, run budgets, and a deterministic fake provider with success/failure/slow-stream fixtures. Evidence: deterministic tests cover fake success/failure/slow behavior, bounded cancellation against an uncooperative provider, elapsed/token ceilings, tighter-only overrides, and borrowed/owned disposal semantics.
- [x] **P01.B.4:** Add an approval state-machine skeleton, initially exercised with simulated operations; enforce expiry, denial, and duplicate-response handling. Evidence: approval tests verify core-generated immutable digests, approve-once, idempotent identical duplicates, conflicting responses, denial, expiry, unknown IDs, and cancellation revocation.
- [x] **P01.B.5:** Add optional store interfaces and an ephemeral implementation. Decide the local durable format before implementing saved sessions. Evidence: store tests verify immutable contiguous records, filtered reads, reconciliation, deletion, disposal, and default assistant history; [ADR 0010](../../docs/decisions/0010-local-durable-session-format.md) selects the deferred durable format.

## 01.C — Add provider and host adapters

- [x] **P01.C.1:** Implement the chosen provider adapter, normalizing streamed output, tool-call assembly, errors, cancellation, and available usage metadata. Evidence: adapter contract tests cover fragmented SSE text, assembled JSON tool arguments, normalized usage, sanitized HTTP failures, malformed streams, and abort propagation.
- [x] **P01.C.2:** Add capability checks and bounded transient retries. Do not expose credentials or vendor-specific response objects in SDK events. Evidence: lifecycle and adapter tests verify required streaming, neutral capability reporting, capped transient retries, no authentication/stream retries, and sanitized errors.
- [x] **P01.C.3:** Build a minimal CLI with configuration loading, provider credential injection, event rendering, and interrupt handling. Define machine-readable output and stable exit statuses. Evidence: CLI tests verify `.env` configuration, wrapper injection, human and JSON-lines rendering, secret-safe failures, and stable exit mappings; command smoke checks cover help and invalid-provider status 2.
- [x] **P01.C.4:** Build `examples/embedded-host` against public exports only. Drive it without stdin/stdout and use asynchronous simulated approvals. Evidence: architecture checks enforce the core root import, while embedded-host tests drive asynchronous approval and denial without process or terminal APIs.
- [x] **P01.C.5:** Write lifecycle/API documentation and test error, cancellation, disposal, slow consumer, and host disconnect behavior. Evidence: the foundation API guide documents lifecycle, approvals, provider configuration, errors, JSON output, and exits; deterministic core tests cover structured errors, cancellation, ownership/disposal, and slow consumers, and the CLI test maps host disconnect to status 130.
- [x] **P01.C.6:** Run the accepted baseline protocol and freeze initial latency, memory, usage, and cost budgets before Phase 02. Evidence: the versioned 2026-11-19 baseline records 5 warm-ups plus 20 measured deterministic samples per scenario, 3 bounded live Gemini samples, environment/fixture/limit metadata, usage and paid-tier-equivalent cost, and reviewed budgets with at least 20% deterministic p95 headroom.

## Verification and exit gate

- [x] Fake-provider sessions produce predictable ordered events and exactly one terminal result. Evidence: lifecycle, event, budget, and approval suites pass with deterministic providers.
- [x] Both CLI and embedded example drive the same API; importing core performs no network or process actions. Evidence: package-root export, architecture, CLI, embedded-host, and parent-branch smoke checks pass.
- [x] A configured live provider completes a synthetic request, and authentication/timeouts map to documented errors. Evidence: three bounded Gemini Flash-Lite samples completed; adapter contracts cover sanitized authentication and timeout/error mappings.
- [x] Cancellation and resource cleanup pass deterministic tests. No repository writes or command execution are enabled yet. Evidence: cancellation, host-disconnect, ownership, disposal, and capability tests pass; workspace capabilities remain disabled in both hosts.
- [x] Record latency/usage baseline from the spike and set initial performance budgets before later optimization. Evidence: the [2026-11-19 foundation baseline](../../evaluation/baselines/phase-01-foundation-2026-11-19.md) freezes local and live latency, memory, byte, token, retry, cancellation, and cost budgets.
