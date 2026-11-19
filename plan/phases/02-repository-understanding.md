# Phase 02 — Repository understanding and read-only Q&A

Outcome: the library answers repository questions using selected local evidence.  
Dependencies: Phase 01; workspace access policy and target fixtures agreed.  
Deliverables: workspace adapter, read/search tools, context assembly, grounded answers, read-only CLI workflow.

## 02.A — Implement bounded workspace access

- [x] **P02.A.1:** Create the local workspace adapter with canonical root binding, relative resource references, file versions, and capability reporting. Evidence: local-workspace contract tests verify canonical directory opening, workspace-bound relative references, SHA-256 version changes, read-only capabilities, cross-workspace rejection, and structured invalid-root failures.
- [x] **P02.A.2:** Implement file listing, lexical search, and bounded line-range reads. Define stable behavior for ignored, binary, oversized, missing, or unreadable files. Evidence: bounded workspace tests verify sorted capped listing, case-insensitive lexical search, result truncation, versioned line reads, and structured skipped/error behavior for binary, oversized, missing, unsupported, and invalid-range resources.
- [x] **P02.A.3:** Enforce explicit exclusions, default sensitive-file protection, root containment, and symlink policy at access time. Evidence: policy tests verify hard credential/dependency exclusions, host globs, hierarchical ignore and negation rules, nested-repository isolation, traversal and absolute-path rejection, non-traversal of excluded directories, and changed-symlink containment rechecks without protected reads.
- [x] **P02.A.4:** Capture dirty-worktree and untracked-file state when Git is present; retain useful read-only behavior for non-Git folders. Evidence: Git-state tests verify modified and untracked resources, branch/head metadata, policy-filtered excluded entries, preservation of dirty content, safe refusal to inherit a parent worktree, and successful reads with an explicit non-Git status.

## 02.B — Select and explain context

- [x] **P02.B.1:** Build query-driven context selection: discovery → search candidates → targeted reads → deduplication → bounded prompt assembly. Evidence: deterministic context tests cover lexical and path ranking, targeted bounded ranges, range deduplication, prompt caps, missing evidence, and unsupported workspace capabilities.
- [x] **P02.B.2:** Accept host context hints and versioned snapshots without editor-specific types. Treat snapshots as untrusted and disclose their origin. Evidence: host-neutral hint tests verify selected line ranges, opaque host versions, untrusted snapshot labeling, and prompt origin disclosure.
- [x] **P02.B.3:** Budget tokens/bytes before provider requests and handle over-budget or missing context explicitly. Evidence: context and run tests verify pre-request byte/token estimates, bounded omissions, structured `CONTEXT_NOT_FOUND`, `CONTEXT_LIMIT_EXCEEDED`, and run-budget failures before provider invocation.
- [x] **P02.B.4:** Track provenance for selected snippets and produce file/range references. Revalidate or label stale references when the workspace changes. Evidence: reference tests verify resource/range/origin/version provenance and label changed workspace content stale before returning the run result.
- [x] **P02.B.5:** Implement the bounded model/tool loop with schema validation and read-only tool capability checks. Prevent repeated unproductive tool calls. Evidence: core loop tests verify advertised read-only tools, strict schemas, capability enforcement, model/tool/byte limits, duplicate-call rejection, grounded results, and Gemini tool declaration forwarding.

## 02.C — Complete the read-only user workflow

- [x] **P02.C.1:** Add CLI repository selection, question input, streaming output, source references, cancellation, and clear missing-credential errors. Evidence: CLI tests verify explicit repository resolution, repository-aware questions through the public SDK, streamed text, current file/range sources, JSON output, host-signal cancellation, stable exits, and credential errors without secret disclosure.
- [x] **P02.C.2:** Surface selected-context metadata and provider disclosure through SDK events so hosts can offer inspection. Evidence: event and provider tests verify ordered `provider.disclosed` and `context.selected` events, Gemini model/storage disclosure, versioned references and budgets, and the absence of raw selected source text from context metadata.
- [x] **P02.C.3:** Add configurable local session persistence if needed, with schema versioning, deletion, redaction, and no credential serialization. Evidence: the optional local store contract suite verifies explicit opt-in, versioned checksummed JSONL records, restrictive permissions, single-writer locking, sensitive-key redaction, interrupted-tail reconciliation, corruption refusal, deletion, and CLI exclusion of an in-repository state directory. Ephemeral storage remains the default.
- [x] **P02.C.4:** Evaluate explanation/navigation tasks and inspect poor retrieval cases before adjusting ranking or prompts. Evidence: the deterministic repository Q&A harness passes 8 of 8 reviewed tasks with required claims, current citations, zero forbidden references, and no side effects. The [evaluation report](../../evaluation/results/phase-02-repository-qa-2026-11-19.md) records the initial 6/8 run, inspected failures, narrow term-selection adjustments, final results, distractor selection, and live-model limitation.

## Verification and exit gate

- At least 7 of 8 initial Q&A tasks meet the agreed grounding rubric, subject to finalized Phase 00 targets.
- Both hosts can ask questions and cancel; no write or execution capability is reachable in read-only mode.
- Excluded files, path traversal, and symlink escapes are blocked in tests; outbound payload assertions contain no seeded secrets.
- Large and unsupported files produce bounded, understandable outcomes rather than memory exhaustion.
- Publish an internal read-only alpha with documented limitations and evaluation results.

Verification evidence: `npm run check` passes all formatting, lint, architecture,
type, test, build, and export checks across 17 test files. The deterministic
repository Q&A gate passes 8 of 8 tasks. The internal alpha limitations and
retrieval observations are recorded in the linked evaluation report; live-model
assessment remains opt-in and provider/model configurable.
