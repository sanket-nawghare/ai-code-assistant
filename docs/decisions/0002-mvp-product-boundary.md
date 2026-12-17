# Decision 0002 — MVP product boundary

- Status: Accepted
- Date: 2026-11-16
- Decision IDs: D01, D10
- Task: P00.A.3

## Context

The product must prove that a reusable library can safely support a useful local
coding workflow before adding editor presentation, hosted operation, additional
providers, or autonomous behavior. The MVP boundary must be concrete enough to
reject attractive work that does not contribute to its release criteria.

## Decision

The MVP is a host-neutral SDK with a thin CLI as its first production consumer.
The CLI may use only documented public SDK exports; core code cannot import CLI
or future editor types. A non-terminal embedded example must be able to drive the
same lifecycle, event, approval, cancellation, and result contracts.

### Included capabilities

1. **One local workspace.** Open one policy-bounded local Git worktree in the
   language, size, and platform range defined by Decision 0001.
2. **One production model provider.** Normalize one selected provider behind an
   adapter. Provider SDK types, credentials, and model-specific events do not
   enter the public API. Deterministic tests use a fake provider.
3. **Repository Q&A.** Discover, search, and read permitted files using bounded
   local context, then answer with supporting file and line references and no
   side effects.
4. **Reviewed edits.** Produce a structured, version-bound change proposal; show
   its diff; apply only the exact approved payload; reject stale or replayed
   approval; and preserve unrelated user changes.
5. **Controlled validation.** Preview an executable, argument array, working
   directory, requested capabilities, and limits; run it only after exact
   approval through an executor that reports its real isolation guarantees.
6. **Truthful lifecycle and evidence.** Stream ordered public events, support
   cancellation, enforce resource budgets, report structured failures and usage
   when available, and distinguish proposed, applied, validated, failed, and
   unverified work.
7. **Disclosure and policy.** Start read-only unless the host deliberately
   enables more capability. Respect workspace/exclusion policy and disclose that
   selected source may be sent to the configured cloud provider.

The complete MVP workflow is: open a workspace, request an explanation or small
change, inspect bounded context, review and approve an exact patch when needed,
review and approve a validation command when needed, and receive a terminal
summary supported by adapter receipts.

### Deferred capabilities

- A VS Code extension release or any editor-specific UI. Phase 01 must preserve
  editor-compatible contracts; the extension itself belongs to Phase 06.
- Multiple production providers, semantic indexing, embeddings, and advanced
  retrieval. These require measured demand after the lexical baseline.
- Hosted workspaces, remote execution, shared accounts, teams, billing,
  administration, or multi-repository workflows.
- Inline completion, predictive autocomplete, visual app generation, and voice.
- Unattended/background work, persistent broad approvals, autonomous commits,
  pushes, merges, deployments, dependency installation, and arbitrary network
  tools.
- Durable learned preferences, skill graphs, visual workflow composition, and
  framework-specific orchestration in the public API. Only their documented
  extension boundaries are prepared during the MVP.

## Acceptance boundary

The eight cases in `docs/acceptance-cases.md` define the product-level behavior.
The MVP is not complete unless both the SDK consumer and CLI satisfy the
applicable cases, unapproved side effects remain zero, and the release gates in
the quality plan pass. A polished CLI alone cannot substitute for SDK
independence, and a correct proposal without safe approval/application cannot be
counted as reviewed editing.

## Scope control

- New work must map to a current phase task and its exit gate.
- Implementation that belongs to a deferred capability waits for its phase even
  if a package boundary has already been reserved for it.
- If an MVP acceptance case requires a new capability, update this decision and
  its tradeoffs before expanding implementation.
- Spikes are disposable unless separately reviewed against the accepted public
  contracts, security policy, and package boundaries.

## Consequences

Phase 01 can focus on a small vertical slice through the public SDK, fake
provider, event stream, cancellation, and thin CLI. Repository retrieval,
editing, and execution remain sequenced behind their safety gates. The provider
and isolation choices remain open until their dedicated Phase 00 tasks; this
decision fixes their product roles, not their implementations.

## Review triggers

Revisit the boundary only when an acceptance case cannot be met without a scope
change, evaluation demonstrates that the lexical or single-provider baseline is
not viable, or the MVP has passed its release gate and a later phase begins.
