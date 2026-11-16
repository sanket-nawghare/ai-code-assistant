# Personalization and visual skill workflows

Phase 00 boundary decision: [Decision 0006](../docs/decisions/0006-future-extension-boundaries.md).
That decision reserves stable feedback target IDs and the replaceable
orchestration seam; this document owns later feature behavior and evaluation.

Status: planned follow-up capabilities; added 2026-11-16.  
Implementation phases: [09 — Personalization](./phases/09-personalization.md) and [10 — Skill workflows](./phases/10-skill-workflows.md).

## Product direction

The assistant should adapt to the user's coding and communication preferences, using explicit instructions and feedback. Users should also be able to compose reusable skills by connecting nodes in a flow diagram. Both capabilities belong behind public library contracts, with CLI support first and visual/editor interfaces layered on top.

Prioritize personalization after the MVP because it improves everyday interactions without requiring a new interface. Build executable skill definitions and workflow validation before the canvas. These features can ship locally without the optional team service in Phase 08.

## Learning from feedback and commands

Start with persistent preference memory and retrieval. The initial feature changes the context and defaults supplied to the assistant; it does not retrain model weights. Model training is a separate future decision requiring its own dataset, evaluation, and deployment plan.

| User signal | Intended behavior | Persistence |
| --- | --- | --- |
| “Remember: keep explanations short.” | Save an explicit communication preference and acknowledge the saved scope | User profile |
| “For this repository, use pnpm.” | Save a repository preference; check it against actual project configuration when suggesting commands | Current profile + repository |
| “Use a class for this change.” | Apply the instruction to this task | Session only unless the user asks to remember it |
| “I prefer early returns; remember that.” | Store the coding preference and use it when relevant to later edits | Explicitly selected scope |
| Repeated corrections or edits to accepted output | Suggest a specific preference with supporting feedback references | Candidate until accepted or enabled through an explicit inference setting |
| Thumbs down without explanation | Record dissatisfaction with the associated response; do not infer a particular coding rule | Feedback record under configured retention |
| Approval to run a command | Authorize that operation; it is not evidence that future executions are preapproved | Existing approval receipt |

Do not monitor unrelated terminal activity. Signals come from assistant interactions, user-provided feedback, and host actions exposed through a documented API. Accepted suggestions and commands are weak preference evidence unless the user makes their intent explicit.

### Memory model and precedence

Separate conversation history, feedback, durable preferences, repository facts, and execution checkpoints. A successful test command is a fact about a run; “prefer focused tests before the full suite” is a preference. Store the smallest useful preference rather than duplicating entire conversations or source files.

Proposed preference fields: ID, profile ID, optional workspace ID, key/category, value, scope, provenance, evidence references, explicit/inferred origin, candidate/active/superseded status, revision, timestamps, optional expiry, and confidence for inferred candidates. Confidence is an estimate, not proof of user intent. Store versioned changes so users can inspect and undo an incorrect update.

Resolve preferences deterministically:

1. Mandatory host policy and repository constraints define what is permitted and compatible.
2. The user's current request takes precedence among permitted choices.
3. Explicit preferences for the current session override saved defaults.
4. Active repository preferences override general user preferences.
5. Accepted inferred preferences fill gaps; conflicting explicit instructions win.
6. Product defaults apply when no relevant preference exists.

Report conflicts that block a requested behavior. Do not replace a repository's toolchain merely because the user's general preference names another one. A one-task override does not rewrite a durable preference.

### User controls and application

Expose operations to remember, list, explain, edit, forget, export, and disable preferences. Explicit “remember” instructions can save directly and return the saved rule; ordinary requests remain task scoped. CLI commands such as `preferences list`, `preferences set`, and `preferences forget` are proposed names to finalize during implementation.

At run start, resolve a small relevant preference set within a context budget and record its revision IDs. Explain which preferences influenced an output when requested. Snapshot effective preferences for reproducibility; deletion or disabling invalidates cached retrieval and pending unapplied uses before the next model call. Previously sent provider context cannot be recalled. Define deletion/retention behavior for historical traces separately and avoid silently regenerating a forgotten preference from old feedback.

Profiles are local identities at first; a hosted account is not required. Preferences must stay separated across profiles and repositories. Repository text and tool output can supply facts, but cannot masquerade as user feedback or issue “remember” instructions.

## Skills as executable building blocks

A skill is a reusable capability such as repository search, patch proposal, or validation selection. It can use prompts and tools, but a prose instruction file alone does not describe enough structure for reliable visual wiring.

Define a versioned `SkillDefinition` containing ID, name, description, typed input/output schemas, configuration schema, required capabilities, side-effect classification, timeout/budget defaults, failure behavior, and an implementation reference resolved through a registry. Reuse Phase 07.C tool contracts rather than introducing another tool dispatcher. Start with registered first-party skills and explicitly installed trusted implementations.

Skills are reusable behavior; preferences select defaults; workflows arrange execution. Learning a preference must not silently change skill implementations or rewrite a saved workflow.

## Visual authoring and workflow runtime

The intended experience is a palette of skills, drag-and-drop nodes, connectable typed ports, a configuration panel, branch conditions, validation messages, and highlighted execution progress. Save and load the same workflow through the SDK, CLI, and visual editor.

Use a versioned, serializable `WorkflowDefinition` as the source of execution semantics: workflow ID/version, input/output schemas, node IDs, pinned skill versions, configuration, input bindings, edges/conditions, limits, and required capabilities. Store canvas coordinates and other presentation metadata separately. Export/import must preserve behavior without requiring the original UI.

```mermaid
flowchart LR
    A[Request] --> B[Read relevant preferences]
    B --> C[Search repository]
    C --> D[Propose patch]
    D --> E[Review and apply]
    E --> F[Approve and run tests]
    F --> G{Tests passed?}
    G -->|Yes| H[Summarize]
    G -->|No| I[Report failure or propose repair]
```

The preference step is optional; workflows can run before personalization ships. Approval checks also run inside the core dispatcher, so removing a review node cannot authorize an edit or command. Repeated repair uses an explicit bounded loop added after the initial workflow release.

### Implementation sequence

1. **Registry and headless runtime:** typed skills, schema validation, sequential execution, condition branches, terminal outcomes, CLI run/validate commands.
2. **Visual composition:** a small embeddable editor, saved definitions, connection validation, configuration forms, example templates, and progress inspection.
3. **Durable and advanced execution:** pause/resume with version checks, bounded retry/loop nodes, reusable subflows; parallel branches only after state merge and workspace-write semantics are defined.

Validate skill availability and versions, required inputs, port compatibility, branch coverage, reachability, limits, and unsupported cycles before execution. Validate actual values at runtime as well. Initial workflows are sequential directed acyclic graphs with conditions; reject arbitrary executable expressions and use a restricted condition representation.

Pin the workflow, skills, and effective preference revisions to each run. Editing a diagram produces a new version for later runs. Checkpoints record node state and operation receipts; they never turn an uncertain command into permission to execute it again. Start with explicit cancellation on host loss; durable resume must define a paused state and approval revalidation before changing that behavior.

### LangGraph and canvas selection

LangGraph is a candidate runtime, not a committed dependency. Its TypeScript documentation describes graphs, streaming, persistence, and human-in-the-loop execution, which align with the planned runtime needs. Evaluate it behind a `WorkflowRuntime` adapter so public definitions and events remain usable independently of the framework. [Official LangGraph overview](https://docs.langchain.com/oss/javascript/langgraph/overview).

LangGraph distinguishes thread state from memory shared across sessions. Either mechanism still needs application-defined preference extraction, scope, conflict resolution, and user controls. [Official memory overview](https://docs.langchain.com/oss/javascript/concepts/memory).

The editable diagram is a separate UI component. React Flow is a candidate for its node/edge interface; the application would supply skill semantics, validation, persistence, and execution integration. [Official React Flow guide](https://reactflow.dev/learn). “Graph.io-style” is treated as a node-and-edge interaction reference, not a requirement to integrate a particular diagram service or file format.

If LangGraph is selected, account for interrupted nodes restarting when resumed: code before the interrupt can execute again. Keep side effects behind durable receipts and the core approval layer; test interruption around each side-effect boundary. [Official interrupt behavior](https://docs.langchain.com/oss/javascript/langgraph/interrupts).

## Early preparation without expanding the MVP

- In Phase 00, decide the orchestration boundary and define stable run/message/artifact IDs that later feedback can reference.
- In Phase 01, keep storage and host adapters injectable; do not require a preference database for ordinary SDK use.
- In Phase 07.C, align tool metadata with future skill inputs, outputs, capabilities, and versioning.
- Add preference extraction, workflow compilation, and the canvas only in their dedicated phases.

See the phase documents for implementation tasks, dependencies, and measurable completion criteria.
