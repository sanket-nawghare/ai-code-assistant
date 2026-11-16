# Decision 0006 — Future preference, skill, and workflow boundaries

- Status: Accepted boundary; features deferred
- Date: 2026-11-16
- Decision IDs: D11, D12, D13
- Task: P00.B.5

## Context

Personalization and visual skill workflows are planned after the MVP. The MVP
must preserve stable identities and replaceable orchestration seams now, while
avoiding storage, framework, canvas, or authority behavior that belongs to
later phases.

## Decision

### Stable feedback targets

Phase 01 assigns immutable opaque IDs to artifacts that a future feedback record
may target:

```ts
export type FeedbackTarget =
  | { kind: "run"; runId: string }
  | { kind: "message"; runId: string; messageId: string }
  | { kind: "change_proposal"; runId: string; proposalId: string }
  | { kind: "apply_receipt"; runId: string; receiptId: string }
  | { kind: "execution_receipt"; runId: string; receiptId: string };
```

IDs identify the exact immutable artifact, not its display position or current
text. A revised proposal/message receives a new ID. Persisted records carry
their schema version, workspace/session/run lineage, creation time, and content
digest where applicable so a later feedback subsystem can reject an ambiguous
or missing target.

MVP code generates and serializes these IDs but does not accept, infer, store,
or apply user feedback. A host-provided profile ID is an opaque namespace, not
proof of authentication.

### Preference boundary

Phase 09 may add optional `PreferenceStore` and `PreferenceResolver` adapters.
They remain separate from session history and return immutable, revisioned
records with scope, provenance, confidence/status, and deletion state. Core
consumes only a bounded resolved snapshot plus provenance IDs for the current
run; it never queries a database or infers durable rules directly.

Effective precedence is:

1. Security policy, capability limits, and mandatory repository/host rules.
2. The explicit current request and task-only corrections.
3. Explicit active preferences in the narrowest applicable scope.
4. User-approved inferred preferences.
5. Host/product defaults.

Preferences cannot grant filesystem, command, network, credential, or approval
authority; increase resource limits; weaken exclusions; or make a denial
persistent. Candidate inference is side-effect-free until a user accepts it.
Hosts must be able to list, explain, edit, disable, forget, and export preference
records and their provenance.

### Skill boundary

A future skill is a versioned portable definition plus an installed
implementation:

```ts
export interface SkillDefinition {
  schemaVersion: 1;
  id: string;
  version: string;
  inputSchema: JsonSchema;
  outputSchema: JsonSchema;
  configSchema?: JsonSchema;
  requiredCapabilities: readonly CapabilityRequirement[];
  effects: readonly ("none" | "model" | "workspace_write" | "command")[];
}
```

Definitions contain JSON-compatible schemas and capability/effect metadata, not
closures, credentials, framework nodes, UI components, or ambient imports.
Registry lookup uses exact ID/version and fails closed when unavailable or
incompatible. Skill implementations invoke model/tools only through existing
core dispatch, budgets, policy, approvals, and receipts.

The MVP does not create a skill registry or reinterpret existing tools as
installable skills. Phase 07.C defines shared tool contracts; Phase 10 owns
skill implementation and packaging.

### Workflow boundary

Workflow definitions are portable data with separately versioned presentation
metadata:

```ts
export interface WorkflowDefinition {
  schemaVersion: 1;
  id: string;
  revision: string;
  inputs: JsonSchema;
  outputs: JsonSchema;
  nodes: readonly WorkflowNode[];
  edges: readonly WorkflowEdge[];
  limits: WorkflowLimits;
}

export interface WorkflowPresentation {
  schemaVersion: 1;
  workflowId: string;
  workflowRevision: string;
  positions: Readonly<Record<string, { x: number; y: number }>>;
  collapsed?: readonly string[];
}
```

Node IDs are stable within a workflow revision. Nodes pin skill versions and
declare typed bindings, conditions, and effect metadata. The executable
definition contains no canvas coordinates or framework-specific serialization.
The canvas edits definitions and consumes events; it does not execute tools or
hold provider credentials.

Initial workflow execution is acyclic and headless. Loops, durable pause/resume,
parallel effects, and replay require later explicit contracts. A resumed flow
never reuses an approval or assumes an uncertain side effect did not occur.

### Replaceable orchestration seam

The MVP run controller owns public lifecycle, event sequencing, budgets,
approval validation, tool dispatch, terminal results, and disposal. Its planning
loop delegates through an implementation-private driver boundary:

```ts
interface OrchestrationDriver {
  start(input: DriverInput, services: DriverServices, signal: AbortSignal): DriverRun;
}

interface DriverRun {
  events: AsyncIterable<DriverEvent>;
  result: Promise<DriverResult>;
}
```

`DriverServices` exposes normalized provider requests and policy-controlled tool
dispatch, never raw adapters. Driver events/results are converted into the SDK
event/result protocol by core. The driver cannot emit public sequence numbers,
approve operations, persist authority, or bypass the dispatcher.

Phase 01 implements a small bounded native driver. The interface remains
internal until more than one implementation proves it. Contract tests must be
able to substitute a deterministic driver so later framework adoption does not
change host semantics.

LangGraph is a candidate for a Phase 10.B runtime adapter only. Its spike must
demonstrate cancellation, streaming/backpressure, approval pauses, typed state,
error mapping, checkpoints, side-effect reconciliation, packaging, and no
framework types in public definitions. Failure to meet those gates leaves the
native driver in place. No LangGraph dependency is added for the MVP or visual
canvas work.

## Cross-cutting rules

- Preference and workflow features consume existing policy; they never expand
  it or create unattended execution mode.
- Every applied preference and executed workflow node produces provenance/event
  evidence without exposing protected preference content or hidden reasoning.
- Optional adapters are absent by default. The base SDK/CLI must install, run,
  and pass acceptance cases without preference, skill, workflow, graph, or
  canvas packages.
- Schema versions for feedback, preferences, skills, workflows, checkpoints,
  and presentation metadata are independent and reject unsupported majors.
- Deleting/forgetting preference data does not delete immutable safety receipts;
  retained receipts contain only minimal target/provenance identifiers.

## Alternatives considered

| Option | Outcome |
| --- | --- |
| Adopt LangGraph in Phase 01 | Rejected; a framework must prove fit behind the SDK rather than shape it |
| Store preferences in session history | Rejected; retention, scope, provenance, and forget behavior differ |
| Put canvas layout in executable workflows | Rejected; it couples headless runtime compatibility to one editor |
| Let skills call adapters directly | Rejected; it bypasses policy, approvals, budgets, and receipts |
| Reuse mutable display positions as feedback targets | Rejected; edits and stream coalescing make them ambiguous |

## Review triggers

Review when Phase 09 defines preference behavior, Phase 07.C defines shared tool
contracts, Phase 10 begins the LangGraph/canvas spikes, durable resume is added,
or a new feature cannot be expressed without exposing framework state.

## Related design

- [Personalization and workflow design](../../plan/personalization-and-workflows.md)
- [SDK contract v1](../contracts/sdk-v1.md)
- [Phase 09](../../plan/phases/09-personalization.md)
- [Phase 10](../../plan/phases/10-skill-workflows.md)
