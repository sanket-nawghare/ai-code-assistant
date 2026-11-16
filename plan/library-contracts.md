# Library API and integration contracts

Status: accepted design contract for Phase 00. The normative v1 surface,
lifecycle invariants, event semantics, adapter responsibilities, approval
binding, structured errors, and ownership/disposal rules are defined in
[SDK contract v1](../docs/contracts/sdk-v1.md). The examples below remain a
readable overview and do not override the normative contract.

## Consumer lifecycle

```ts
const assistant = createAssistant({
  provider,
  workspace,
  executor,       // Optional: no command capability when absent
  store,          // Optional: ephemeral sessions when absent
  policy,
  telemetry,      // Optional; content-free by default
});

const session = await assistant.createSession({ workspaceId });
const run = session.start({ input, contextHints, signal });

for await (const event of run.events) {
  host.render(event);
  if (event.type === "approval.requested") {
    const decision = await host.requestApproval(event.request);
    await run.respondToApproval(event.request.id, decision);
  }
}

const result = await run.result;
await session.close();
await assistant.dispose();
```

Production examples must demonstrate cleanup in `finally`, cancellation of pending UI prompts, and handling rejected construction/session calls. Run failure uses a structured terminal result; malformed API calls may reject with documented SDK errors.

## Required public types

| Contract | Required fields or behavior |
| --- | --- |
| `AssistantOptions` | Adapters, policy, resource limits, optional store and telemetry; validated on construction |
| `Session` | ID, workspace binding, `start`, history access subject to retention, `close` |
| `RunHandle` | ID, event iterator, terminal result promise, `cancel`, `respondToApproval` |
| `ContextHint` | Resource, optional line range, snapshot version, origin such as selection or diagnostic |
| `WorkspaceAdapter` | Discover, search, read, obtain versions, prepare/apply/recover a change set; capability report |
| `ProviderAdapter` | Normalized messages, streaming response, tool requests, cancellation, capability and usage reports |
| `ExecutorAdapter` | Prepare an execution preview, execute an approved specification, cancel, report isolation guarantees |
| `SessionStore` | Versioned append/read, retention/delete, crash recovery state; no credentials |
| `RunResult` | Terminal status, summary, references, changes, command receipts, usage, warnings, structured error if any |

The provider cannot access adapters directly. The core dispatcher is the only path from a model tool request to workspace or process operations.

## Provider configuration and wrappers

The active AI provider is runtime configuration, not a core dependency. A host
or composition package selects a provider and model, obtains credentials from
its secret source, and constructs the corresponding wrapper implementing
`ProviderAdapter`. Each wrapper owns its vendor SDK or HTTP protocol and maps
normalized SDK requests/events to and from that provider's native API.

Core never switches on vendor names and never receives vendor request, response,
error, usage, or credential types. Adding or changing a provider wrapper must
not change session lifecycle, tool authorization, approval, or public event
contracts. All wrappers must pass the same provider conformance suite and report
capabilities so unsupported behavior fails during session setup rather than
mid-run.

## Run state and events

Proposed states: `created → running ↔ awaiting_approval → completed | failed | cancelled`. An approval timeout yields a documented failure or denial result; it must not approve by default. Terminal transitions occur exactly once. Closing an instance cancels active runs and releases adapter resources according to documented ownership rules.

Every event includes `schemaVersion`, `sessionId`, `runId`, monotonically increasing `sequence`, `timestamp`, and a typed payload. Minimum event families:

- `run.started`, `run.completed`, `run.failed`, `run.cancelled`.
- `message.delta`, `message.completed` for user-facing assistant output; do not expose hidden reasoning.
- `context.selected` with paths, ranges, and budget metadata, excluding raw content by default.
- `tool.started`, `tool.completed`, `tool.failed` with safe summaries and evidence references.
- `patch.proposed`, `patch.applied`, `patch.conflicted`, `patch.recovery_required`.
- `approval.requested`, `approval.resolved`, `approval.expired`.
- `command.output` with bounded/redacted chunks and `usage.updated`.

Define queue limits and slow-consumer behavior. Coalesce display deltas or spool bounded output where appropriate; never silently discard approvals or terminal events. If the host stops consuming events, cancellation/disposal must still work. Document whether only one iterator consumer is supported; MVP should support one.

## Approval contract

An approval request includes operation ID, run ID, kind, immutable payload digest, affected paths or executable/arguments, working directory, relevant content versions, environment key names, risk explanation, and expiry. The initial choices are approve once or deny. Broad persistent approvals are deferred.

- A decision authorizes only its exact payload and active run.
- Duplicate decisions are idempotently acknowledged or rejected using documented codes; they never duplicate execution.
- Changed content or commands require a new request. Expired, cross-session, replayed, and unknown approvals fail closed.
- The host may deny an action even if core policy would allow it. It cannot approve an action prohibited by core policy.
- Cancellation or host disconnect revokes pending approvals and terminates active execution as supported.

## Patch and execution receipts

`ChangeSet` contains proposal ID, workspace ID, base versions/hashes, create/update/delete operations, display diff, rationale, and digest. Start with text files; explicitly reject binary and unsupported encoding operations. Preserve line endings and unrelated content.

`ApplyReceipt` records exactly which files changed, before/after versions, recovery references, and partial-failure state. Multi-file filesystem changes are not inherently atomic: preflight all files, journal progress, and reconcile failures. Recovery must never overwrite new user changes without a fresh conflict check.

`CommandSpec` contains executable, argument array, cwd, explicit environment overlay, timeout, output limits, and requested network/filesystem capabilities. Avoid implicit shell interpretation. `ExecutionReceipt` records exit code or signal, elapsed time, truncated-output indicators, and cancellation/isolation state. Environment values and secrets are not included in event payloads.

## Errors, budgets, and compatibility

Stable error codes should distinguish invalid configuration, unsupported capability, provider authentication/rate limit/timeout, context limit, policy denial, stale proposal, workspace conflict, command timeout, cancellation, and store corruption. Include retryability and user-action guidance without exposing secrets.

Set per-run ceilings for model calls, tool calls, tokens, elapsed time, bytes read, output bytes, and repair attempts. Retry transient model requests only within a bounded retry policy. Never replay writes or commands merely because transport failed.

Publish a versioned public entry point; prevent hosts from importing package internals. Document compatibility, deprecation, and session schema migration policies. Use provider and host contract suites to verify adapters against the same behavior.

## Later personalization and workflow contracts

Prepare stable run/message/artifact identifiers in Phase 01 so feedback can refer to an exact output. The following optional contracts are implemented in [Phase 09](./phases/09-personalization.md) and [Phase 10](./phases/10-skill-workflows.md), not required for MVP construction:

| Contract | Planned behavior |
| --- | --- |
| `FeedbackRecord` | Identifies profile, workspace, run/output target, signal type, correction/reason if supplied, and evidence source |
| `PreferenceStore` | Scoped, versioned preferences with provenance; list/update/delete/export operations and retention |
| `PreferenceResolver` | Resolves applicable preferences against current request and constraints; returns effective revisions and conflict explanations |
| `SkillDefinition` / registry | Versioned typed inputs, outputs, configuration, required capabilities, effects, and installed implementation lookup |
| `WorkflowDefinition` | Portable nodes, bindings, conditions, pinned skill versions, and limits; separate presentation metadata |
| `WorkflowRuntime` | Validate/start workflows through SDK run handles; execute tools through existing policy; report node state and receipts |

Proposed event extensions include `preference.proposed`, `preference.changed`, `preference.applied`, and `workflow.node.started/completed/failed/skipped`. Finalize schemas and compatibility behavior in the owning phase. Durable workflow pause/resume needs an explicit lifecycle extension and checkpoint contract; do not reinterpret `cancelled` as resumable or revive an old approval automatically.

Hosts may provide a local profile identity before hosted authentication exists. Keep framework-specific graph/checkpointer objects and canvas state out of the public assistant API. [Behavior and precedence](./personalization-and-workflows.md).
