# Phase 00 — Discovery and contracts

Outcome: an agreed, testable scope and library design before feature implementation.  
Dependencies: none.  
Deliverables: decision records, SDK contract draft, fixture inventory, threat model, implementation backlog.

## 00.A — Confirm the first supported workflow

- [x] **P00.A.1:** Turn the [product scenarios](../product-scope.md) into acceptance cases with inputs, expected evidence, and failure behavior. See [MVP acceptance cases](../../docs/acceptance-cases.md).
- [x] **P00.A.2:** Choose initial repository languages, size range, operating systems, and expected developer environment. Record unsupported cases explicitly. See [Decision 0001](../../docs/decisions/0001-initial-repository-and-platform-support.md).
- [x] **P00.A.3:** Confirm the MVP boundary: SDK plus CLI, one provider, repository Q&A, reviewed edits, controlled validation. Keep editor UI and hosted features in later phases. See [Decision 0002](../../docs/decisions/0002-mvp-product-boundary.md).
- [x] **P00.A.4:** Establish fixture repositories and the initial evaluation task set, including held-out tasks and adversarial cases. See the [fixture inventory](../../docs/evaluation/fixture-inventory.md) and [20-task manifest](../../evaluation/task-set.yaml).

## 00.B — Validate technology and API choices

- [x] **P00.B.1:** Compare runtime/package constraints for a TypeScript SDK, CLI, and future VS Code host using current official documentation. Select tooling and pin the initial supported runtime. See [Decision 0003](../../docs/decisions/0003-runtime-and-package-tooling.md) and [the runtime pin](../../.node-version).
- [x] **P00.B.2:** Spike one model provider's streaming, tool requests, cancellation, errors, usage reporting, and context limits. Use synthetic input and an explicit cost ceiling. The credentialed Gemini Interactions spike passed with synthetic input, `store: false`, and a fail-closed USD 0.02 ceiling. See [Decision 0004](../../docs/decisions/0004-first-model-provider.md) and the [spike](../../spikes/gemini-interactions/README.md).
- [x] **P00.B.3:** Finalize [library contracts](../library-contracts.md): lifecycle, events, adapters, public types, approvals, structured errors, and ownership/disposal rules. See the normative [SDK contract v1](../../docs/contracts/sdk-v1.md).
- [x] **P00.B.4:** Define package export and versioning strategy. Decide whether the first distribution is private/internal or public and select a license before release. See [Decision 0005](../../docs/decisions/0005-packaging-versioning-and-distribution.md).
- [x] **P00.B.5:** Document the future preference, skill, and workflow boundaries; reserve stable feedback target IDs and a replaceable orchestration interface. Record LangGraph as a candidate for a later runtime spike without making the canvas or personalization a prerequisite for MVP. See [Decision 0006](../../docs/decisions/0006-future-extension-boundaries.md).

## 00.C — Establish security and delivery gates

- [x] **P00.C.1:** Review [security requirements](../security-and-privacy.md); define workspace access, exclusions, cloud disclosure, and default policy. See [Decision 0007](../../docs/decisions/0007-workspace-access-and-default-security-policy.md).
- [x] **P00.C.2:** Choose the initial command isolation approach and supported guarantees. Specify fail-closed behavior for unsupported restrictions. See [Decision 0008](../../docs/decisions/0008-initial-command-isolation.md).
- [x] **P00.C.3:** Finalize measurable quality thresholds and define how performance/cost budgets will be established after the foundation spike. See [Decision 0009](../../docs/decisions/0009-quality-gates-and-budget-baseline.md).
- [x] **P00.C.4:** Break the next phase into reviewable issues, assign owners, and estimate from the selected stack and available capacity. Evidence: [Phase 01 issue backlog](../phase-01-issue-backlog.md).

## Exit gate

- D02–D06 and initial D08–D09 decisions are recorded, or a documented blocker prevents dependent implementation.
- An example consumer API can represent CLI and editor-like workflows without importing host types.
- Acceptance cases, evaluation fixtures, and safety gates have expected outcomes.
- The team can identify the next concrete implementation issue without inventing missing product requirements.

No production feature is required to finish this phase. Any spikes are disposable unless reviewed against the agreed contracts.
