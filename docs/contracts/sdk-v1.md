# SDK contract v1

- Status: Accepted design contract
- Contract version: `1`
- Event schema version: `1`
- Date: 2026-11-16
- Task: P00.B.3

This document is normative for the initial public SDK. “Must” and “must not”
describe compatibility or safety requirements. TypeScript snippets describe
public shape; implementation-only fields and helpers are omitted.

## Design invariants

1. The SDK core imports no CLI, editor, provider SDK, filesystem, or process
   implementation. Those capabilities arrive through public adapter contracts.
2. A model cannot call an adapter directly. Every requested operation passes
   core schema validation, budgets, policy, and approval checks.
3. A run has exactly one terminal result. Its result promise resolves for
   completed, failed, denied, and cancelled outcomes; operational failures are
   data, not rejected result promises.
4. Patch application and command execution require a scoped approval for the
   exact active operation. Read policy may deny reads but cannot grant writes.
5. Provider, host, and adapter-specific types do not appear in public core
   signatures or serialized records.
6. Closing or disposing is idempotent, bounded, and never revives authority or
   silently resumes an interrupted side effect.
7. Provider selection is runtime composition. Core depends only on
   `ProviderAdapter`; a vendor wrapper translates the normalized contract to its
   API and must not leak vendor types, credentials, or lifecycle semantics.

## Public entry point

The package exposes one documented root entry point. Hosts must not import
package internals.

```ts
export declare function createAssistant(options: AssistantOptions): Assistant;

export interface AssistantOptions {
  provider: ProviderAdapter;
  workspace: WorkspaceAdapter;
  executor?: ExecutorAdapter;
  store?: SessionStore;
  telemetry?: TelemetryAdapter;
  policy?: PolicyConfig;
  limits?: Partial<ResourceLimits>;
  ownership?: Partial<AdapterOwnership>;
}

export interface Assistant extends AsyncDisposable {
  createSession(input: CreateSessionInput): Promise<Session>;
  dispose(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}
```

`createAssistant` performs synchronous structural configuration validation and
may throw `SdkError` with `INVALID_CONFIGURATION`. It performs no network,
filesystem, process, credential, or telemetry work. Capability probing and
workspace binding happen asynchronously in `createSession`.

Unknown option fields are ignored only where normal JavaScript structural typing
allows them; unknown serialized enum values fail validation. Defaults are
read-only policy, ephemeral sessions, no executor, no telemetry, and borrowed
adapter ownership.

## Identity and resources

All IDs are non-empty opaque strings. The SDK generates assistant/session/run,
message, event, operation, proposal, command, and receipt IDs. Hosts may attach
their own correlation metadata but cannot choose an ID that authorizes an
operation.

```ts
export interface WorkspaceResource {
  workspaceId: string;
  path: string;
}

export interface LineRange {
  start: { line: number; column?: number };
  end: { line: number; column?: number };
}

export interface ContextHint {
  resource: WorkspaceResource;
  range?: LineRange;
  version?: ContentVersion;
  origin: "selection" | "diagnostic" | "open_document" | "host";
  textSnapshot?: string;
}
```

Public workspace paths use forward slashes, are relative to the declared
workspace root, contain no `.` or `..` segments, and are never absolute URLs or
host filesystem paths. An adapter maps them to its native resource type after
containment checks. Line numbers and columns are one-based; ranges are
half-open. A `ContentVersion` is an opaque adapter value with stable equality
semantics within one workspace binding.

## Session and run lifecycle

```ts
export interface CreateSessionInput {
  workspaceId: string;
  metadata?: Readonly<Record<string, string>>;
}

export interface StartRunInput {
  input: string;
  contextHints?: readonly ContextHint[];
  signal?: AbortSignal;
  limits?: Partial<ResourceLimits>;
  metadata?: Readonly<Record<string, string>>;
}

export interface Session extends AsyncDisposable {
  readonly id: string;
  readonly workspaceId: string;
  start(input: StartRunInput): RunHandle;
  history(options?: HistoryOptions): AsyncIterable<HistoryItem>;
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

export interface RunHandle {
  readonly id: string;
  readonly events: AsyncIterable<RunEvent>;
  readonly result: Promise<RunResult>;
  cancel(reason?: string): Promise<void>;
  respondToApproval(
    requestId: string,
    decision: ApprovalDecision,
  ): Promise<ApprovalResponseReceipt>;
}
```

Run states are:

```text
created -> running <-> awaiting_approval -> completed | failed | cancelled
```

- One session permits one active run. `start` while another run is nonterminal
  throws `RUN_ALREADY_ACTIVE` without creating a run or provider request.
- `start` synchronously validates input and returns a handle. Work begins on a
  later microtask so a host can attach event consumption immediately.
- The optional abort signal is observed from start until terminal transition.
  An already-aborted signal creates a run that resolves cancelled without
  invoking an adapter.
- `cancel` is asynchronous and idempotent. It revokes pending approvals, aborts
  provider work, asks active side-effect adapters to cancel, and waits only for
  the configured cancellation deadline. Completed side effects remain recorded.
- `result` resolves exactly once to the authoritative terminal state and never
  rejects for provider, workspace, executor, policy, budget, or cancellation
  outcomes. Programming misuse such as an unknown approval response rejects the
  individual method call with `SdkError`.
- `close` rejects new runs, cancels the active run, waits for its terminal result
  within disposal limits, flushes configured session records, and is idempotent.
- History returns only records allowed by the configured store/retention policy.
  Ephemeral sessions may return an empty iterator after the active run ends.

## Event protocol

```ts
export interface EventBase<TType extends string, TPayload> {
  schemaVersion: 1;
  id: string;
  sessionId: string;
  runId: string;
  sequence: number;
  timestamp: string;
  type: TType;
  payload: TPayload;
}
```

`sequence` starts at 1 and increases by one for every event in a run.
`timestamp` is an RFC 3339 UTC instant used for display/audit, never event
ordering. Consumers order by `sequence`. Event payloads are immutable snapshots.

Minimum event families are:

- `run.started`, `run.completed`, `run.failed`, `run.cancelled`.
- `message.delta`, `message.completed`.
- `context.selected` with resources, ranges, versions, and budget counts but no
  raw source content by default.
- `tool.started`, `tool.completed`, `tool.failed`.
- `patch.proposed`, `patch.applied`, `patch.conflicted`,
  `patch.recovery_required`.
- `approval.requested`, `approval.resolved`, `approval.expired`.
- `command.output` with stream name, monotonically increasing chunk index,
  bounded text, and truncation state.
- `usage.updated` with normalized observed token/request values.
- `output.truncated` identifying the family and omitted byte/event counts when
  known.

Only one iterator consumer is supported. A second iterator attempt throws
`EVENT_STREAM_ALREADY_CONSUMED`. The iterator yields one terminal `run.*` event
whose state matches `result`, then ends. Stopping iteration does not cancel the
run; hosts must call `cancel` or close the session.

The implementation keeps a bounded data queue and a reserved control queue.
It may coalesce adjacent `message.delta` events and truncate/coalesce
`command.output`, emitting `output.truncated`. It must never discard or reorder
approval, patch receipt/conflict, error, usage-final, or terminal events.
Cancellation and result completion do not depend on a host continuing to drain
events.

Event schema version `1` permits new event types and optional payload fields in
minor SDK releases. Removing a type/field, changing its meaning, or adding a
required payload field needs a new event schema major version.

## Results and references

```ts
export type RunStatus = "completed" | "failed" | "cancelled" | "denied";

export interface RunResult {
  schemaVersion: 1;
  sessionId: string;
  runId: string;
  status: RunStatus;
  summary: string;
  references: readonly SourceReference[];
  changes: readonly ChangeReceipt[];
  commands: readonly ExecutionReceipt[];
  usage: UsageSummary;
  warnings: readonly RunWarning[];
  error?: SerializedSdkError;
}
```

References carry workspace resource, content version, and half-open line range.
`completed` means the requested run reached its intended terminal path; it does
not imply a proposal was applied or validation passed. The summary and typed
receipts must state proposed/applied/validated/failed/unverified separately.
`denied` means a required host approval was denied or expired without another
successful path. `cancelled` lists completed receipts before cancellation.

## Adapter contracts

Every adapter exposes a stable `kind`, semantic `contractVersion`, capability
report, and optional idempotent `dispose`. Capability probing has no side
effects beyond the minimum required to validate configuration.

```ts
export interface ProviderAdapter extends DisposableAdapter {
  readonly kind: string;
  capabilities(): Promise<ProviderCapabilities>;
  stream(request: ProviderRequest, signal: AbortSignal): AsyncIterable<ProviderEvent>;
}

export interface WorkspaceAdapter extends DisposableAdapter {
  readonly kind: string;
  capabilities(workspaceId: string): Promise<WorkspaceCapabilities>;
  discover(request: DiscoverRequest, signal: AbortSignal): Promise<DiscoverResult>;
  search(request: SearchRequest, signal: AbortSignal): Promise<SearchResult>;
  read(request: ReadRequest, signal: AbortSignal): Promise<ReadResult>;
  prepareChange(request: PrepareChangeRequest, signal: AbortSignal): Promise<ChangeSet>;
  applyChange(request: ApplyChangeRequest, signal: AbortSignal): Promise<ApplyReceipt>;
  recover(request: RecoveryRequest, signal: AbortSignal): Promise<RecoveryReceipt>;
}

export interface ExecutorAdapter extends DisposableAdapter {
  readonly kind: string;
  capabilities(): Promise<ExecutorCapabilities>;
  prepare(request: PrepareExecutionRequest, signal: AbortSignal): Promise<CommandPreview>;
  execute(request: ExecuteRequest, signal: AbortSignal): Promise<ExecutionReceipt>;
  cancel(executionId: string, reason?: string): Promise<CancellationReceipt>;
}

export interface SessionStore extends DisposableAdapter {
  readonly kind: string;
  capabilities(): Promise<StoreCapabilities>;
  append(record: SessionRecord): Promise<AppendReceipt>;
  read(request: StoreReadRequest): AsyncIterable<SessionRecord>;
  reconcile(request: ReconcileRequest): Promise<ReconcileReceipt>;
  delete(request: StoreDeleteRequest): Promise<DeleteReceipt>;
}
```

- Provider events contain normalized text deltas, tool requests, terminal
  provider state, usage, and provider errors. They never expose hidden reasoning
  and never contain executable callbacks.
- The host or composition layer constructs exactly one active provider wrapper
  from provider/model configuration and secret references. Core does not branch
  on provider names. Gemini, OpenAI, and future local wrappers implement the same
  interface and conformance suite; capability differences are explicit data.
- Workspace reads return content, canonical public resource, content version,
  encoding/line-ending metadata, and truncation status. The adapter rechecks
  path containment/exclusions at access and write time.
- `prepareChange` has no write effect. `applyChange` accepts an approved immutable
  change set and current-version requirements. It preflights all targets,
  journals progress, and reports partial/recovery state rather than claiming
  cross-file atomicity.
- Executor previews and receipts use executable plus argument array; shell text
  is not an MVP command contract. Capability reports state actual isolation,
  network, filesystem, environment, cancellation, and process-tree guarantees.
- Store records are versioned and append-oriented. Store implementation never
  receives credentials or approval authority and cannot resume a pending side
  effect after reload.

Adapter contract suites use the same conformance cases for production and fake
implementations. Throwing an unrecognized value is normalized to
`ADAPTER_FAILURE`; adapters should throw `AdapterError` with a safe code,
retryability, and cause when possible.

## Approvals

```ts
export type ApprovalKind = "change.apply" | "command.execute";
export type ApprovalDecision =
  | { decision: "approve_once" }
  | { decision: "deny"; reason?: string };

export interface ApprovalRequest {
  schemaVersion: 1;
  id: string;
  operationId: string;
  sessionId: string;
  runId: string;
  kind: ApprovalKind;
  payloadDigest: string;
  payload: ChangeApprovalPayload | CommandApprovalPayload;
  createdAt: string;
  expiresAt: string;
}
```

The digest covers a canonical serialization of every effect-bearing field,
including run/operation identity, workspace, affected resource and base
versions, patch operations, or executable/arguments/cwd/environment key names
and capability requests. Display-only rationale is included in the request but
cannot conceal an effect-bearing field. The concrete canonicalization and hash
algorithm are versioned with the serialized approval schema.

- Approval is valid only for the active request ID, operation, run, session,
  payload digest, unexpired time, current content versions, and current policy.
- A decision cannot broaden core/host policy. Approve-once is consumed whether
  the operation succeeds, conflicts, or partially fails.
- Duplicate identical decisions return an idempotent receipt. A different
  second decision returns `APPROVAL_ALREADY_RESOLVED`. Unknown, expired,
  cross-run, replayed, or changed requests fail closed.
- Denial and expiry emit resolution evidence and do not trigger an equivalent
  operation under another tool. A revised operation gets a new operation ID,
  digest, request, and approval.
- Cancellation, session close, or host disconnect resolves pending approvals as
  revoked/denied and prevents later responses from granting authority.

## Changes and execution receipts

`ChangeSet` contains schema/proposal/workspace IDs, base versions/digests,
ordered create/update/delete text operations, display diff, rationale, and
payload digest. MVP rejects binary content, unsupported encodings, edits to
protected metadata/state, and an operation whose display diff does not match
its canonical operations.

`ApplyReceipt` records per-file before/after versions, whether each write
occurred, journal/recovery references, conflict details, and partial-failure
state. Recovery checks the current version before every compensating write and
never overwrites a newer user change.

`CommandSpec` contains executable, argument array, workspace-relative cwd,
explicit environment overlay, timeout, output limits, and requested filesystem,
network, and process capabilities. Approval displays environment key names but
never secret values. `ExecutionReceipt` records start/end/elapsed time, exit
code or signal, bounded output references, truncation, timeout/cancellation,
isolation actually applied, and any surviving-process warning.

Transport uncertainty never causes an automatic replay of a change or command.

## Errors

```ts
export interface SerializedSdkError {
  code: SdkErrorCode;
  message: string;
  retryable: boolean;
  userAction?: string;
  details?: Readonly<Record<string, string | number | boolean>>;
}

export class SdkError extends Error {
  readonly code: SdkErrorCode;
  readonly retryable: boolean;
  readonly userAction?: string;
  readonly details?: Readonly<Record<string, string | number | boolean>>;
}
```

Stable v1 error codes are:

| Area | Codes |
| --- | --- |
| Configuration/lifecycle | `INVALID_CONFIGURATION`, `UNSUPPORTED_CAPABILITY`, `SESSION_CLOSED`, `ASSISTANT_DISPOSED`, `RUN_ALREADY_ACTIVE`, `EVENT_STREAM_ALREADY_CONSUMED` |
| Input/budget | `INVALID_INPUT`, `RESOURCE_LIMIT_EXCEEDED`, `CONTEXT_LIMIT_EXCEEDED` |
| Provider | `PROVIDER_AUTHENTICATION`, `PROVIDER_RATE_LIMIT`, `PROVIDER_TIMEOUT`, `PROVIDER_UNAVAILABLE`, `PROVIDER_INVALID_RESPONSE` |
| Policy/approval | `POLICY_DENIED`, `APPROVAL_DENIED`, `APPROVAL_EXPIRED`, `APPROVAL_INVALID`, `APPROVAL_ALREADY_RESOLVED` |
| Workspace/change | `RESOURCE_NOT_FOUND`, `RESOURCE_EXCLUDED`, `WORKSPACE_ESCAPE`, `UNSUPPORTED_CONTENT`, `STALE_PROPOSAL`, `WORKSPACE_CONFLICT`, `CHANGE_PARTIAL_FAILURE`, `RECOVERY_REQUIRED` |
| Execution | `COMMAND_REJECTED`, `COMMAND_TIMEOUT`, `COMMAND_CANCEL_FAILED`, `COMMAND_FAILED` |
| Store/adapter | `STORE_CORRUPT`, `STORE_VERSION_UNSUPPORTED`, `ADAPTER_FAILURE` |
| Terminal | `CANCELLED`, `INTERNAL_ERROR` |

Messages and details are safe for host display/logging and contain no
credentials, raw protected source, environment values, or hidden provider
reasoning. Unknown provider/adapter failures become a non-retryable
`ADAPTER_FAILURE` or `INTERNAL_ERROR` unless evidence supports a safer mapping.
Retryability is advisory and never authorizes replay of side effects.

## Resource limits

```ts
export interface ResourceLimits {
  elapsedMs: number;
  modelCalls: number;
  toolCalls: number;
  inputTokens: number;
  outputTokens: number;
  bytesRead: number;
  eventQueueBytes: number;
  commandOutputBytes: number;
  repairAttempts: number;
  cancellationGraceMs: number;
}
```

Assistant defaults form the maximum envelope. Session/run overrides may only
tighten limits unless a host constructs a new assistant with broader explicit
policy. Limits are checked before an operation and while streaming. Exhaustion
produces a truthful terminal failure; it does not silently truncate evidence
except for the documented output/event coalescing behavior.

## Ownership and disposal

```ts
export type Ownership = "borrowed" | "owned";
export interface AdapterOwnership {
  provider: Ownership;
  workspace: Ownership;
  executor: Ownership;
  store: Ownership;
  telemetry: Ownership;
}
```

Adapters are borrowed by default. The host retains responsibility for borrowed
adapter lifetime and may share them across assistants if their capability
contract permits it. An owned adapter is disposed exactly once by the assistant
after active runs/sessions are cancelled and session state is flushed.

`assistant.dispose` is idempotent, rejects new sessions/runs immediately,
closes sessions, waits within configured disposal/cancellation bounds, and then
disposes owned adapters in reverse dependency order: telemetry, store,
executor, workspace, provider. It attempts every cleanup even after one fails
and rejects once with a safe aggregate `SdkError` after cleanup. Run results
still resolve independently. Hosts must call disposal from `finally`; process
exit and garbage collection are not lifecycle mechanisms.

## Compatibility

- Public TypeScript exports, error codes, event schema, serialized approvals,
  receipts, results, and store records are compatibility surfaces.
- Additive optional fields/types are minor-version changes. Removing or
  redefining them, changing ownership defaults, or weakening approval/policy
  invariants requires a major SDK version and migration guidance.
- Adapter `contractVersion` and persisted record `schemaVersion` are independent
  of the npm package version. Unsupported future major schemas fail closed.
- Provider model names, prompts, internal orchestration, and adapter SDK types
  are configuration/implementation details, not core compatibility promises.
- Replacing one conforming provider wrapper with another does not change the
  assistant/session/run API. Provider-specific configuration may evolve within
  its wrapper without becoming a serialized core contract.

## Required contract examples

Phase 01 must implement examples/tests for:

1. A non-terminal consumer that constructs fake adapters, consumes ordered
   events, cancels a run, awaits its result, and disposes in `finally`.
2. A pending approval that is denied, expired, replayed, and cancelled.
3. Slow/no event consumption with successful cancellation and a terminal result.
4. Borrowed adapters that remain usable after assistant disposal and owned
   adapters disposed exactly once even when another adapter fails cleanup.
5. Provider/workspace/executor fake adapters passing their conformance suites
   without importing CLI or editor types.
