# Phase 03 — Reviewed editing and recovery

Outcome: the assistant proposes and safely applies a bounded, approved change set.  
Dependencies: Phase 02 and working approval contracts.  
Deliverables: patch proposals, review events, guarded application, recovery receipts, editing CLI workflow.

## 03.A — Represent and preview changes

- [x] **P03.A.1:** Define structured create/update/delete operations with base versions, affected paths, rationale, display diff, and immutable digest. Evidence: core change-contract tests cover immutable structured operations, ordered affected paths, rationale, versioned bases, deterministic display diffs, and digest sensitivity.
- [x] **P03.A.2:** Convert model proposals into validated operations; reject malformed edits, protected paths, unsupported encodings, and binaries. Evidence: proposal-validation and local-workspace tests reject malformed/duplicate operations, conflicting targets, protected resources, binaries, and bounded-content violations before proposal creation.
- [x] **P03.A.3:** Generate reviewable diffs from actual base content and proposed content, preserving line endings and unrelated text. Evidence: diff tests cover create/update/delete headers, compact unchanged context, CRLF normalization, mixed-ending preservation, and full proposed content.
- [x] **P03.A.4:** Emit `patch.proposed` and approval requests without writing files. Support preview in CLI and editor-like test hosts. Evidence: core and CLI tests verify explicit approval, proposal rendering, editor-like snapshot versions, and unchanged workspace content in preview mode.

## 03.B — Apply with conflict checks

- [x] **P03.B.1:** Bind approval to proposal digest, run, workspace, path set, and base versions; implement approve-once and deny behavior. Evidence: approval tests verify immutable proposal/run/workspace/path/base bindings, approve-once idempotence, contradictory duplicate rejection, and denial without writes.
- [x] **P03.B.2:** Preflight all operations, check write policy and current content, and acquire the workspace write guard before mutation. Evidence: local-workspace tests verify all-target preflight, policy and version checks, zero mutation on a later stale target, and concurrent-writer rejection.
- [x] **P03.B.3:** Stage writes safely where supported, journal multi-file progress, and produce exact application receipts. Do not claim cross-file atomicity. Evidence: create/update/delete tests verify staged mutations, restrictive journal permissions, per-operation progress, exact before/after receipts, and core application of the approved proposal only.
- [x] **P03.B.4:** Preserve dirty and untracked user files; reject stale bases and conflicting create/delete operations with actionable error details. Evidence: conflict tests preserve unrelated dirty/untracked content, retain user-created targets, report missing/stale versions with review guidance, and reject a post-review escaping symlink without touching its target.
- [x] **P03.B.5:** Prevent approval replay and duplicate application even if the host resends a response or the process restarts. Evidence: approval state-machine tests reject contradictory replay while returning identical duplicates idempotently; durable-journal tests reject the same application after reopening the workspace adapter.

## 03.C — Recover and report

- [x] **P03.C.1:** Implement interruption reconciliation and change-specific recovery references. Avoid whole-repository resets. Evidence: simulated partial-write tests reopen the adapter, reconcile per-operation journal state, and return a reference scoped only to the interrupted proposal and its affected paths.
- [x] **P03.C.2:** Before reverting applied content, compare expected post-apply versions; stop if newer user changes would be overwritten. Require appropriate approval for recovery writes. Evidence: recovery tests reject newer user content with path/action details, restore only matching post-apply content, leave base-state paths unchanged, require a separately bound approval, and never invoke the provider.
- [x] **P03.C.3:** Explain proposed versus applied versus unvalidated work in the final result. Execution-based validation belongs to Phase 04. Evidence: terminal results expose proposal status, exact application/recovery receipts, explicit `not-run` validation with a Phase 04 reason, and a matching warning.
- [x] **P03.C.4:** Add CLI preview, approval/denial, conflict presentation, and explicit recovery workflow. Noninteractive mode fails or returns a pending/denied result without default approval. Evidence: CLI tests cover rendered preview, explicit apply approval, deny-by-default behavior, actionable stale-path output, and credential-free explicit recovery by ID or digest.

## Verification and exit gate

- Approved changes match the reviewed proposal; denied, expired, replayed, and stale proposals produce no unauthorized writes.
- Tests cover mixed line endings, create/update/delete, concurrent edits, symlink changes, partial failures, and recovery conflicts.
- An editor-like adapter exercises versioned unsaved snapshots without depending on VS Code.
- Relevant bounded edit fixtures produce correct proposed/applied diffs; full behavioral validation is completed in Phase 04.
- Ship an editing alpha with a clear record of which operations are supported.

Verification evidence: `npm run check` passes formatting, lint, architecture,
type, all 20 test files, build, and package-export checks. The suite covers
mixed line endings, bounded create/update/delete, concurrent and stale edits,
post-review symlink replacement, partial-write reconciliation, recovery
conflicts, replay after adapter restart, and editor-like unsaved snapshots. The
editing-alpha capabilities and Phase 04 validation limitation are documented in
the CLI, core, and local-workspace package READMEs.
