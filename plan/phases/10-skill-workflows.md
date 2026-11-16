# Phase 10 — Composable skills and visual workflows

Outcome: users connect reusable skills in a diagram and run the saved workflow through any supported host.  
Dependencies: Phase 05 plus the versioned tool extension contracts in Phase 07.C; Phase 06 only for VS Code canvas integration. Phase 09 is optional for personalization nodes; Phase 08 is not required.  
Deliverables: skill registry, workflow schema/runtime, CLI authoring support, embeddable canvas, execution inspection.  
Design: [Personalization and visual skill workflows](../personalization-and-workflows.md).

## 10.A — Define skills and saved workflows

- [ ] **P10.A.1:** Define versioned `SkillDefinition` contracts for typed ports, configuration, required capabilities, effects, failure behavior, and implementation references; reuse Phase 07.C tool policy.
- [ ] **P10.A.2:** Package initial first-party skills for search, context selection, patch proposal, application, validation, and summarization. Add preference lookup if Phase 09 is available.
- [ ] **P10.A.3:** Define `WorkflowDefinition`, a registry, deterministic input/output bindings, restricted conditions, graph validation results, and schema migrations. Separate canvas metadata from execution semantics.
- [ ] **P10.A.4:** Validate missing/incompatible skill versions, unsupported cycles, unreachable nodes, branch coverage, incomplete inputs, and incompatible ports before running. Reject embedded arbitrary code in imported definitions.

## 10.B — Implement headless execution

- [ ] **P10.B.1:** Run a LangGraph TypeScript spike against the existing SDK contracts: streaming, approval pause, cancellation, isolation of sessions, checkpointing, interrupted effects, packaging, and runtime compatibility. Record whether to adopt it in a runtime adapter.
- [ ] **P10.B.2:** Implement sequential and conditional execution behind `WorkflowRuntime`; map node outcomes to SDK events and existing terminal results. Start with acyclic graphs.
- [ ] **P10.B.3:** Route all tool effects through the core dispatcher and existing approvals; recheck actual inputs, file versions, and limits at execution time.
- [ ] **P10.B.4:** Add CLI validate/run/import/export commands and an SDK-only example. Pin workflow and skill versions per run and define workflow input/output receipts.
- [ ] **P10.B.5:** Implement a dry run using fixtures/fake adapters with no provider calls or side effects. Present its result as structural/simulated validation, not proof that generated code is correct.

## 10.C — Build visual authoring

- [ ] **P10.C.1:** Evaluate a node/edge editor such as React Flow against embedding, accessibility, licensing, and supported-host requirements; record the choice.
- [ ] **P10.C.2:** Build a reusable canvas with skill palette, typed connections, configuration forms, conditional edges, validation messages, undo/redo, and save/load.
- [ ] **P10.C.3:** Display running/completed/failed/waiting/skipped node states, safe inputs/outputs, and approval prompts using public SDK events.
- [ ] **P10.C.4:** Provide an embedded demonstration host and, when available, a VS Code webview wrapper with validated host messages. Keep execution and credentials in the host process.
- [ ] **P10.C.5:** Round-trip workflows between visual editor, serialized definition, and CLI. Editing an active workflow creates a new version for subsequent runs.

## 10.D — Add durable and advanced flow behavior

- [ ] **P10.D.1:** Design and implement checkpoint/resume with explicit paused-state semantics, retention, version checks, and reconciliation of uncertain operations. Extend the public lifecycle contract before enabling durable pause.
- [ ] **P10.D.2:** Test interruption immediately before and after every side effect. Resuming or retrying must not duplicate a patch or command; require fresh approval when authority or inputs are stale.
- [ ] **P10.D.3:** Add bounded retry/loop nodes and reusable subflows after sequential execution passes its release gate. Define retryable errors and stop conditions per node.
- [ ] **P10.D.4:** Defer concurrent branches until deterministic state merge, cancellation, budgets, and workspace writer conflicts have explicit semantics and tests.

## Verification and exit gates

- **Headless release (10.A–B):** at least six deterministic workflows cover success, conditional failure, denied approval, cancellation, invalid schema, and missing skill versions. All pass through the SDK and CLI.
- **Visual beta (10.C):** save/load/import/export preserves execution meaning; visual and CLI runs of the same version produce equivalent deterministic outcomes and evidence. Invalid connections are explained before execution.
- **Durable release (10.D):** restart and retry tests do not duplicate side effects; stale approvals and incompatible checkpoints are rejected with recovery guidance.
- The default assistant remains usable without a custom graph. Workflow authoring does not require a hosted account or changes to the CLI-independent library boundary.
- Every stage documents its supported nodes and limits. A simple usable visual builder can ship before loops, subflows, or durable resume.
