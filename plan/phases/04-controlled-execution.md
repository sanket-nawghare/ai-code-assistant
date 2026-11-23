# Phase 04 — Controlled execution and validation loop

Outcome: approved commands validate changes, and the assistant can propose a bounded follow-up when checks fail.  
Dependencies: Phase 03; execution boundary selected in Phase 00.  
Deliverables: executor adapter, command approvals, execution receipts, repair limits, full MVP workflow.

## 04.A — Prepare and authorize commands

- [x] **P04.A.1:** Implement command specifications with executable, arguments, cwd, environment keys, timeout, output limit, and requested isolation capabilities. Evidence: command-contract tests verify immutable specifications and deterministic effect digests covering every requested field.
- [x] **P04.A.2:** Validate cwd and argument schemas; exclude implicit shell parsing. Treat repository scripts as executable code, not trusted declarations. Evidence: validation tests reject shells, command strings, traversal/absolute cwd values, NULs, secret environment keys, and invalid limits while preserving injection-like strings as literal arguments.
- [x] **P04.A.3:** Provide a clear command preview and approval request bound to the exact specification and run. Evidence: preview tests verify executable/argument rendering, untrusted-code warning, environment key-only disclosure, and approval digests bound to command, workspace, limits, isolation, session, and run.
- [x] **P04.A.4:** Implement execution mode/capability negotiation and fail closed when requested restrictions cannot be enforced. Evidence: negotiation tests accept the required Bubblewrap guarantees and reject unavailable, network-sharing, live-workspace, and unsupported hard-limit requests.

## 04.B — Execute and contain effects

- [x] **P04.B.1:** Implement the selected process/isolation adapter for the supported OS, with minimal inherited environment and documented filesystem/network controls. Evidence: adapter tests and a live Bubblewrap probe verify fail-closed Linux capability detection, read-only runtime/system mounts, a disposable workspace overlay, an empty temporary filesystem, network namespace isolation, and a cleared minimal environment; the adapter README records guarantees and limitations.
- [x] **P04.B.2:** Stream bounded, redacted output while recording exit code/signal, duration, truncation, and actual isolation mode. Evidence: execution tests cover stdout/stderr streaming, nonzero exits, sensitive-value redaction, byte truncation, and receipts containing exit status, signal, timing, output accounting, and negotiated isolation.
- [x] **P04.B.3:** Terminate the process tree on timeout, user cancellation, or host disposal. Verify no tracked child processes remain. Evidence: timeout, cancellation, and disposal tests launch child processes and verify the detached process group is terminated with TERM/KILL escalation and no tracked child remains.
- [x] **P04.B.4:** Detect and report workspace changes made by commands, including changes on failure. Do not automatically revert changes whose ownership is uncertain. Evidence: tests detect sandbox writes after successful and failed commands, confirm overlay writes do not reach the host, and separately report unexpected host snapshot differences without reverting them.
- [x] **P04.B.5:** Define restart behavior for interrupted execution. Surface uncertainty and reconcile state; never blindly replay a command. Evidence: journal tests persist restrictive execution records, reconcile running/uncertain records after restart, surface typed uncertainty, and verify reconciliation never invokes a command.

## 04.C — Close the change/validate loop

- [x] **P04.C.1:** Suggest validation commands from inspected project configuration and user intent; require approval before execution. Evidence: validation-loop tests ground an `npm test` suggestion in inspected `package.json`, bind its preview to a `command.execute` approval, execute only after approval, and prove denial produces zero executor calls.
- [x] **P04.C.2:** Feed bounded execution evidence into result synthesis, treating command output as untrusted data. Evidence: receipt formatting tags command output as untrusted, retains bounded stdout/stderr, exit, timing, truncation, and workspace effects, and tests verify the synthesis request contains both the warning and observed evidence.
- [x] **P04.C.3:** On failure, propose a follow-up patch within repair budgets. Every new patch or command requires its own applicable approval. Evidence: an end-to-end deterministic test performs approved patch → approved failing check → separately approved repair → separately approved passing rerun; a second repair is rejected by the configured budget.
- [x] **P04.C.4:** Stop on denial, cancellation, exhausted budgets, repeated no-progress failures, or unsupported capabilities; provide a useful partial result. Evidence: tests cover each stop family, retain prior typed change/command records, reject an identical failed command without an intervening applied change, and fail closed before execution when Bubblewrap guarantees are unavailable.
- [x] **P04.C.5:** Clearly distinguish passing validation, failing validation, and validation not run. Show the command and relevant evidence. Evidence: public results attach `passed`/`failed` command evidence to applied changes while unchanged previews remain `not-run`; CLI tests verify `--validate --approve` renders the exact command, streamed evidence, exit code, and terminal status.

## Verification and exit gate

- All eight [product acceptance scenarios](../product-scope.md) run through both the CLI and embedded test host where applicable.
- Test nonzero exits, hanging subprocesses, large output, injection-like arguments, minimal environment, unsupported isolation, and cancellation.
- Meet the initial bounded-edit and failure/recovery thresholds using actual behavior checks.
- Denial cannot be bypassed through a second tool or automatic retry. External network, installation, deployment, and Git publishing remain outside default MVP capability.
- The first end-to-end MVP candidate completes question → proposal → approval → application → approved validation → evidence-based summary.

Verification record: [Phase 04 acceptance evidence](../../evaluation/results/phase-04-controlled-execution-2026-11-23.md).
