# Phase 05 — SDK and CLI release hardening

Outcome: an installable, documented, measured MVP suitable for initial users and integrators.  
Dependencies: Phase 04 feature-complete candidate.  
Deliverables: packaged SDK/CLI, examples, compatibility policy, release evidence, troubleshooting guides.

## 05.A — Reliability and compatibility

- [x] **P05.A.1:** Run the full deterministic, adversarial, host-parity, and live evaluation suites. Resolve safety gate failures before release.
- [x] **P05.A.2:** Exercise rate limits, provider disconnects, malformed model calls, store corruption, interrupted writes, and orphaned-session reconciliation.
- [x] **P05.A.3:** Test supported OS/runtime combinations and document omissions. Validate path handling, process cancellation, and packaging on each advertised target.
- [x] **P05.A.4:** Measure the agreed latency, memory, context, and usage budgets; address significant regressions using evidence.
- [x] **P05.A.5:** Review telemetry, data retention/deletion, redaction, credential handling, and dependency/license compatibility.

## 05.B — Publishable SDK and host examples

- [x] **P05.B.1:** Define package exports, type declarations, semantic versioning/deprecation policy, and session-schema compatibility/migrations.
- [x] **P05.B.2:** Build distributable artifacts and install them into a clean example project without workspace-only dependency assumptions.
- [x] **P05.B.3:** Document construction, session lifecycle, events, approvals, cancellation, error handling, custom adapters, and disposal with executable examples.
- [x] **P05.B.4:** Provide a minimal embedded host example and an editor-like adapter example that show versioned snapshots and asynchronous approvals.
- [x] **P05.B.5:** Document the CLI's commands, configuration precedence, credentials, policy modes, machine-readable output, exit codes, and local data locations.

## 05.C — Release and feedback

- [x] **P05.C.1:** Prepare a changelog, known limitations, supported workflow guide, disclosure/retention documentation, and troubleshooting steps.
- [x] **P05.C.2:** Freeze an evaluation report with fixture revisions, model settings, sample counts, failed cases, and release gate outcomes.
- [x] **P05.C.3:** Run a pilot installation and end-to-end workflow with initial users; turn reproducible problems into prioritized issues.
- [x] **P05.C.4:** Complete the agreed release review and publish to the chosen internal/public channel according to repository release permissions.
- [x] **P05.C.5:** Define patch-release triage and rollback instructions. Keep previous package artifacts and account for session schema compatibility before downgrading.

## Exit gate

- All [MVP completion criteria](../README.md#mvp-completion-criteria) and required [quality gates](../quality-and-evaluation.md) pass.
- A clean consumer can install and use the library without the CLI, and the packaged CLI completes the full approved workflow.
- SDK usage does not require application-specific global state or terminal interaction.
- Release artifacts, documentation, evaluation evidence, and known limitations are available in the agreed channel.
- Phase 06 can begin against a stable public API rather than internal imports.

## Verification evidence

- 05.A: `evaluation/results/phase-05-a1-release-evaluation-2026-11-26.md`,
  `phase-05-a3-compatibility-2026-11-30.md`,
  `phase-05-a4-performance-2026-11-30.md`, and
  `phase-05-a5-release-safety-2026-11-30.md`; 121 deterministic tests pass on
  Node 24 and 26, repository Q&A passes 8/8, and the live gate passes 3/3.
- 05.B: `evaluation/results/phase-05-b2-packed-install-2026-11-30.md`;
  all six tarballs install into a clean npm consumer, public imports and the CLI
  executable load, declarations/exports pass inspection, and 122 tests include
  the embedded and editor-snapshot host examples.
- 05.C: `evaluation/results/mvp-0.1.0-release-evaluation.md`,
  `mvp-0.1.0-pilot-2026-11-30.md`, and `mvp-0.1.0-release-review.md`;
  six checksummed 0.1.0 artifacts were published to the private local/internal
  channel. Public distribution remains explicitly unauthorized pending license
  notice and npm-scope review.
