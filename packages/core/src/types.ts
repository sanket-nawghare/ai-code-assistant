export type SdkErrorCode =
  | "INVALID_CONFIGURATION"
  | "INVALID_INPUT"
  | "UNSUPPORTED_CAPABILITY"
  | "ASSISTANT_DISPOSED"
  | "SESSION_CLOSED"
  | "RUN_ALREADY_ACTIVE"
  | "EVENT_STREAM_ALREADY_CONSUMED"
  | "RESOURCE_LIMIT_EXCEEDED"
  | "CONTEXT_NOT_FOUND"
  | "CONTEXT_LIMIT_EXCEEDED"
  | "TOOL_INVALID_REQUEST"
  | "TOOL_NOT_ALLOWED"
  | "TOOL_REPEATED_CALL"
  | "CHANGE_INVALID"
  | "CHANGE_CONFLICT"
  | "CHANGE_ALREADY_APPLIED"
  | "CHANGE_PARTIAL_FAILURE"
  | "RECOVERY_CONFLICT"
  | "COMMAND_INVALID"
  | "COMMAND_POLICY_DENIED"
  | "COMMAND_TIMEOUT"
  | "COMMAND_FAILED"
  | "EXECUTOR_UNAVAILABLE"
  | "EXECUTION_UNCERTAIN"
  | "PROVIDER_AUTHENTICATION"
  | "PROVIDER_RATE_LIMIT"
  | "PROVIDER_TIMEOUT"
  | "PROVIDER_UNAVAILABLE"
  | "PROVIDER_INVALID_RESPONSE"
  | "APPROVAL_DENIED"
  | "APPROVAL_EXPIRED"
  | "APPROVAL_INVALID"
  | "APPROVAL_ALREADY_RESOLVED"
  | "STORE_CORRUPT"
  | "STORE_VERSION_UNSUPPORTED"
  | "WORKSPACE_NOT_FOUND"
  | "WORKSPACE_ACCESS_DENIED"
  | "WORKSPACE_OUTSIDE_ROOT"
  | "WORKSPACE_EXCLUDED"
  | "WORKSPACE_UNSUPPORTED_FILE"
  | "WORKSPACE_FILE_TOO_LARGE"
  | "WORKSPACE_CONFLICT"
  | "ADAPTER_FAILURE"
  | "INTERNAL_ERROR"
  | "CANCELLED";

export interface SerializedSdkError {
  code: SdkErrorCode;
  message: string;
  retryable: boolean;
  userAction?: string;
  details?: Readonly<Record<string, string | number | boolean>>;
}

export interface ProviderCapabilities {
  contractVersion: 1;
  streaming: boolean;
  toolCalls?: boolean;
  cancellation?: boolean;
  usageMetadata?: boolean;
}

export interface ProviderDisclosure {
  schemaVersion: 1;
  provider: string;
  model?: string;
  remote: boolean;
  requestStorage: "disabled" | "provider-default";
}

export interface WorkspaceCapabilities {
  contractVersion: 1;
  read: boolean;
  write: boolean;
  list?: boolean;
  search?: boolean;
  versions?: boolean;
  gitStatus?: boolean;
}

export interface WorkspaceResourceReference {
  schemaVersion: 1;
  workspaceId: string;
  path: string;
}

export interface WorkspaceFileVersion {
  schemaVersion: 1;
  algorithm: "sha256";
  value: string;
  byteLength: number;
  modifiedAt: string;
}

export type WorkspaceSkipReason =
  | "explicit-exclusion"
  | "hard-exclusion"
  | "ignored"
  | "binary"
  | "oversized"
  | "symlink"
  | "nested-workspace"
  | "unreadable"
  | "unsupported";

export interface WorkspaceFileEntry {
  resource: WorkspaceResourceReference;
  kind: "file" | "directory" | "symlink";
  byteLength?: number;
  eligible: boolean;
  skipReason?: WorkspaceSkipReason;
}

export interface WorkspaceListRequest {
  path?: string;
  maxEntries?: number;
}

export interface WorkspaceListResult {
  schemaVersion: 1;
  entries: readonly WorkspaceFileEntry[];
  truncated: boolean;
}

export interface WorkspaceReadRequest {
  resource: WorkspaceResourceReference;
  startLine?: number;
  endLine?: number;
}

export interface WorkspaceReadResult {
  schemaVersion: 1;
  resource: WorkspaceResourceReference;
  version: WorkspaceFileVersion;
  startLine: number;
  endLine: number;
  totalLines: number;
  lines: readonly string[];
}

export interface WorkspaceSearchRequest {
  query: string;
  path?: string;
  caseSensitive?: boolean;
  maxResults?: number;
}

export interface WorkspaceSearchMatch {
  resource: WorkspaceResourceReference;
  line: number;
  column: number;
  preview: string;
}

export interface WorkspaceSkippedResource {
  resource: WorkspaceResourceReference;
  reason: WorkspaceSkipReason;
}

export interface WorkspaceSearchResult {
  schemaVersion: 1;
  matches: readonly WorkspaceSearchMatch[];
  skipped: readonly WorkspaceSkippedResource[];
  truncated: boolean;
}

export type WorkspaceGitFileState =
  | "modified"
  | "added"
  | "deleted"
  | "renamed"
  | "copied"
  | "untracked"
  | "conflicted";

export interface WorkspaceGitEntry {
  resource: WorkspaceResourceReference;
  state: WorkspaceGitFileState;
  indexState: string;
  worktreeState: string;
  originalResource?: WorkspaceResourceReference;
}

export interface WorkspaceGitState {
  schemaVersion: 1;
  available: boolean;
  dirty: boolean;
  branch?: string;
  head?: string;
  entries: readonly WorkspaceGitEntry[];
  excludedEntries: number;
  unavailableReason?:
    | "not-a-git-worktree"
    | "workspace-root-not-git-toplevel"
    | "git-unavailable";
}

export interface ChangeCreateOperation {
  schemaVersion: 1;
  kind: "create";
  resource: WorkspaceResourceReference;
  content: string;
}

export interface ChangeUpdateOperation {
  schemaVersion: 1;
  kind: "update";
  resource: WorkspaceResourceReference;
  baseVersion: WorkspaceFileVersion;
  content: string;
}

export interface ChangeDeleteOperation {
  schemaVersion: 1;
  kind: "delete";
  resource: WorkspaceResourceReference;
  baseVersion: WorkspaceFileVersion;
}

export type ChangeOperation =
  | ChangeCreateOperation
  | ChangeUpdateOperation
  | ChangeDeleteOperation;

export interface ChangeDisplayDiff {
  resource: WorkspaceResourceReference;
  unified: string;
}

export interface ChangeProposal {
  schemaVersion: 1;
  id: string;
  workspaceId: string;
  rationale: string;
  operations: readonly ChangeOperation[];
  affectedPaths: readonly string[];
  diffs: readonly ChangeDisplayDiff[];
  digest: string;
  createdAt: string;
}

export type ChangeResultStatus =
  | "proposed"
  | "applied"
  | "denied"
  | "conflicted"
  | "partial"
  | "recovered";

export interface ChangeResult {
  schemaVersion: 1;
  proposal: ChangeProposal;
  status: ChangeResultStatus;
  validation: ChangeValidationResult;
  receipt?: WorkspaceApplyChangeReceipt;
}

export type ChangeValidationResult =
  | { status: "not-run"; reason: string }
  | {
      status: "passed" | "failed";
      commandId: string;
      evidence: string;
    };

export interface CreateChangeProposalInput {
  workspaceId: string;
  rationale: string;
  operations: readonly ChangeOperation[];
  diffs: readonly ChangeDisplayDiff[];
}

export interface ModelChangeOperation {
  kind: "create" | "update" | "delete";
  path: string;
  content?: string;
}

export interface ModelChangeProposal {
  rationale: string;
  operations: readonly ModelChangeOperation[];
}

export interface WorkspaceInspectChangeRequest {
  resource: WorkspaceResourceReference;
}

export interface WorkspaceInspectChangeResult {
  schemaVersion: 1;
  resource: WorkspaceResourceReference;
  exists: boolean;
  version?: WorkspaceFileVersion;
  content?: string;
}

export interface WorkspaceApplyChangeRequest {
  proposal: ChangeProposal;
}

export interface WorkspaceChangeOperationReceipt {
  schemaVersion: 1;
  kind: ChangeOperation["kind"];
  resource: WorkspaceResourceReference;
  status: "applied";
  beforeVersion?: WorkspaceFileVersion;
  afterVersion?: WorkspaceFileVersion;
}

export interface WorkspaceApplyChangeReceipt {
  schemaVersion: 1;
  proposalId: string;
  digest: string;
  status: "applied" | "partial";
  operations: readonly WorkspaceChangeOperationReceipt[];
  recovery?: ChangeRecoveryReference;
}

export interface ChangeRecoveryReference {
  schemaVersion: 1;
  id: string;
  proposalId: string;
  digest: string;
  workspaceId: string;
  completedOperations: number;
  affectedPaths: readonly string[];
}

export interface WorkspaceReconcileChangesResult {
  schemaVersion: 1;
  recoveries: readonly ChangeRecoveryReference[];
}

export interface WorkspaceRecoverChangeRequest {
  recovery: ChangeRecoveryReference;
}

export interface WorkspaceRecoveryOperationReceipt {
  schemaVersion: 1;
  resource: WorkspaceResourceReference;
  action: "restored" | "removed" | "unchanged";
  beforeRecoveryVersion?: WorkspaceFileVersion;
  afterRecoveryVersion?: WorkspaceFileVersion;
}

export interface WorkspaceRecoverChangeReceipt {
  schemaVersion: 1;
  recoveryId: string;
  digest: string;
  status: "recovered";
  operations: readonly WorkspaceRecoveryOperationReceipt[];
}

export interface CommandIsolationRequest {
  filesystem: "workspace-overlay";
  network: "none";
  environment: "minimal";
  process: "isolated-tree";
  hardCpuLimit?: boolean;
  hardMemoryLimit?: boolean;
  diskQuota?: boolean;
  syscallFilter?: boolean;
}

export interface CommandSpec {
  schemaVersion: 1;
  id: string;
  workspaceId: string;
  rationale: string;
  executable: string;
  arguments: readonly string[];
  cwd: string;
  environment: Readonly<Record<string, string>>;
  timeoutMs: number;
  outputLimitBytes: number;
  isolation: CommandIsolationRequest;
  digest: string;
  createdAt: string;
}

export interface CreateCommandSpecInput {
  workspaceId: string;
  rationale: string;
  executable: string;
  arguments?: readonly string[];
  cwd?: string;
  environment?: Readonly<Record<string, string>>;
  timeoutMs?: number;
  outputLimitBytes?: number;
  isolation?: Partial<CommandIsolationRequest>;
}

export interface ModelCommandProposal {
  rationale: string;
  executable: string;
  arguments?: readonly string[];
  cwd?: string;
  environment?: Readonly<Record<string, string>>;
  timeoutMs?: number;
  outputLimitBytes?: number;
  isolation?: Partial<CommandIsolationRequest>;
}

export interface CommandPreview {
  schemaVersion: 1;
  spec: CommandSpec;
  display: string;
  environmentKeys: readonly string[];
  warning: string;
}

export interface ExecutorCapabilities {
  contractVersion: 1;
  available: boolean;
  platform: "linux" | "unsupported";
  isolationMode: "bubblewrap" | "unavailable";
  workspaceOverlay: boolean;
  networkIsolation: boolean;
  minimalEnvironment: boolean;
  processTreeTermination: boolean;
  wallClockTimeout: boolean;
  outputLimit: boolean;
  hardCpuLimit: boolean;
  hardMemoryLimit: boolean;
  diskQuota: boolean;
  syscallFilter: boolean;
  unavailableReason?: string;
}

export interface CommandNegotiatedIsolation {
  mode: "bubblewrap";
  workspaceOverlay: true;
  networkIsolation: true;
  minimalEnvironment: true;
  processTreeTermination: true;
  wallClockTimeout: true;
  outputLimit: true;
  hardCpuLimit: boolean;
  hardMemoryLimit: boolean;
  diskQuota: boolean;
  syscallFilter: boolean;
}

export interface CommandOutputChunk {
  schemaVersion: 1;
  executionId: string;
  stream: "stdout" | "stderr";
  index: number;
  text: string;
  byteLength: number;
}

export interface ExecuteCommandRequest {
  spec: CommandSpec;
  isolation: CommandNegotiatedIsolation;
  onOutput?: (chunk: CommandOutputChunk) => void;
}

export interface ExecutionOutputSummary {
  stdout: string;
  stderr: string;
  capturedBytes: number;
  omittedBytes: number;
  truncated: boolean;
}

export interface ExecutedCommand {
  specId: string;
  digest: string;
  workspaceId: string;
  executable: string;
  arguments: readonly string[];
  cwd: string;
  environmentKeys: readonly string[];
  timeoutMs: number;
  outputLimitBytes: number;
}

export interface CommandWorkspaceChange {
  path: string;
  kind: "created" | "modified" | "deleted";
  scope: "sandbox" | "host";
}

export interface ExecutionReceipt {
  schemaVersion: 1;
  id: string;
  command: ExecutedCommand;
  status: "passed" | "failed" | "timed-out" | "cancelled" | "uncertain";
  startedAt: string;
  endedAt: string;
  durationMs: number;
  exitCode: number | null;
  signal?: string;
  output: ExecutionOutputSummary;
  isolation: CommandNegotiatedIsolation;
  workspaceChanges: readonly CommandWorkspaceChange[];
}

export interface CommandResult {
  schemaVersion: 1;
  spec: CommandSpec;
  preview: CommandPreview;
  status:
    | "proposed"
    | "denied"
    | "passed"
    | "failed"
    | "timed-out"
    | "cancelled"
    | "uncertain";
  receipt?: ExecutionReceipt;
}

export interface ExecutionCancellationReceipt {
  schemaVersion: 1;
  executionId: string;
  found: boolean;
  requestedAt: string;
  reason?: string;
}

export interface ExecutionUncertainty {
  schemaVersion: 1;
  id: string;
  executionId: string;
  specId: string;
  commandDigest: string;
  workspaceId: string;
  executable: string;
  arguments: readonly string[];
  cwd: string;
  startedAt: string;
  reason: "interrupted" | "transport-uncertain";
}

export interface ExecutorReconcileResult {
  schemaVersion: 1;
  uncertainties: readonly ExecutionUncertainty[];
}

export interface ExecutorAdapter extends DisposableAdapter {
  capabilities(): Promise<ExecutorCapabilities>;
  execute(
    request: ExecuteCommandRequest,
    signal: AbortSignal,
  ): Promise<ExecutionReceipt>;
  cancel(
    executionId: string,
    reason?: string,
  ): Promise<ExecutionCancellationReceipt>;
  reconcile(): Promise<ExecutorReconcileResult>;
}

export interface ValidatedChangeOperations {
  schemaVersion: 1;
  workspaceId: string;
  rationale: string;
  operations: readonly ChangeOperation[];
  baseContents: Readonly<Record<string, string>>;
}

export interface ValidateChangeOperationsInput {
  workspace: WorkspaceAdapter;
  workspaceId: string;
  proposal: ModelChangeProposal;
  maxOperations?: number;
  maxContentBytes?: number;
}

export interface ProviderRequest {
  sessionId: string;
  runId: string;
  input: string;
  tools?: readonly ProviderToolDefinition[];
  iteration?: number;
}

export interface ProviderToolDefinition {
  type: "function";
  name: string;
  description: string;
  parameters: Readonly<Record<string, JsonValue>>;
}

export type ProviderEvent =
  | { type: "text.delta"; text: string }
  | { type: "usage"; usage: Partial<UsageSummary> }
  | {
      type: "tool.call";
      id: string;
      name: string;
      arguments: Readonly<Record<string, JsonValue>>;
    }
  | {
      type: "approval.required";
      operationId: string;
      kind: ApprovalKind;
      payload: SimulatedApprovalPayload;
      expiresInMs: number;
    }
  | { type: "completed" };

export interface DisposableAdapter {
  readonly kind: string;
  dispose?(): Promise<void>;
}

export interface ProviderAdapter extends DisposableAdapter {
  capabilities(): Promise<ProviderCapabilities>;
  disclosure?(): Promise<ProviderDisclosure>;
  stream(
    request: ProviderRequest,
    signal: AbortSignal,
  ): AsyncIterable<ProviderEvent>;
}

export interface WorkspaceAdapter extends DisposableAdapter {
  capabilities(workspaceId: string): Promise<WorkspaceCapabilities>;
  list?(request?: WorkspaceListRequest): Promise<WorkspaceListResult>;
  search?(request: WorkspaceSearchRequest): Promise<WorkspaceSearchResult>;
  read?(request: WorkspaceReadRequest): Promise<WorkspaceReadResult>;
  gitState?(): Promise<WorkspaceGitState>;
  inspectChange?(
    request: WorkspaceInspectChangeRequest,
  ): Promise<WorkspaceInspectChangeResult>;
  applyChange?(
    request: WorkspaceApplyChangeRequest,
  ): Promise<WorkspaceApplyChangeReceipt>;
  reconcileChanges?(): Promise<WorkspaceReconcileChangesResult>;
  recoverChange?(
    request: WorkspaceRecoverChangeRequest,
  ): Promise<WorkspaceRecoverChangeReceipt>;
}

export interface ContextSelectionLimits {
  maxDiscoveredEntries: number;
  maxSearchTerms: number;
  maxSearchResultsPerTerm: number;
  maxSnippets: number;
  maxSnippetLines: number;
  maxPromptCharacters: number;
  maxBytes: number;
  maxEstimatedTokens: number;
}

export type ContextOmissionReason =
  | "snippet-count"
  | "prompt-characters"
  | "byte-budget"
  | "token-budget";

export interface ContextOmission {
  resource: WorkspaceResourceReference;
  reason: ContextOmissionReason;
}

export interface ContextBudgetSummary {
  bytes: number;
  estimatedTokens: number;
  maxBytes: number;
  maxEstimatedTokens: number;
}

export type HostContextOrigin =
  | "selection"
  | "open-document"
  | "diagnostic"
  | "host";

export interface HostContextSnapshot {
  text: string;
  version: string;
  baseVersion?: WorkspaceFileVersion;
}

export interface HostContextHint {
  resource: WorkspaceResourceReference;
  startLine?: number;
  endLine?: number;
  origin: HostContextOrigin;
  snapshot?: HostContextSnapshot;
}

export type ContextSnippetOrigin =
  | "lexical-search"
  | "path-discovery"
  | `host-${HostContextOrigin}`;

export type ContextContentVersion =
  | { kind: "workspace"; value: WorkspaceFileVersion }
  | {
      kind: "host-snapshot";
      value: string;
      baseVersion?: WorkspaceFileVersion;
    };

export type ContextReferenceStatus = "current" | "stale" | "unverifiable";

export interface ContextReference {
  schemaVersion: 1;
  resource: WorkspaceResourceReference;
  startLine: number;
  endLine: number;
  origin: ContextSnippetOrigin;
  version: ContextContentVersion;
  status: ContextReferenceStatus;
}

export interface SelectedContextSnippet {
  schemaVersion: 1;
  resource: WorkspaceResourceReference;
  version: ContextContentVersion;
  startLine: number;
  endLine: number;
  lines: readonly string[];
  origin: ContextSnippetOrigin;
  untrusted: boolean;
  score: number;
}

export interface ContextSelectionRequest {
  workspace: WorkspaceAdapter;
  workspaceId: string;
  query: string;
  hints?: readonly HostContextHint[];
  limits?: Partial<ContextSelectionLimits>;
}

export interface ContextSelectionResult {
  schemaVersion: 1;
  query: string;
  snippets: readonly SelectedContextSnippet[];
  prompt: string;
  truncated: boolean;
  budget: ContextBudgetSummary;
  omissions: readonly ContextOmission[];
  references: readonly ContextReference[];
}

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export interface SessionRecord {
  schemaVersion: 1;
  sessionId: string;
  sequence: number;
  timestamp: string;
  type: string;
  data: Readonly<Record<string, JsonValue>>;
}

export interface StoreCapabilities {
  contractVersion: 1;
  durable: boolean;
  supportsDelete: boolean;
}

export interface AppendReceipt {
  schemaVersion: 1;
  sessionId: string;
  sequence: number;
}

export interface StoreReadRequest {
  sessionId: string;
  afterSequence?: number;
}

export interface ReconcileRequest {
  sessionId: string;
}

export interface ReconcileReceipt {
  schemaVersion: 1;
  sessionId: string;
  recordCount: number;
  lastSequence: number;
  repaired: boolean;
  orphaned: boolean;
}

export interface StoreDeleteRequest {
  sessionId: string;
}

export interface DeleteReceipt {
  schemaVersion: 1;
  sessionId: string;
  deletedRecords: number;
}

export interface SessionStore extends DisposableAdapter {
  capabilities(): Promise<StoreCapabilities>;
  append(record: SessionRecord): Promise<AppendReceipt>;
  read(request: StoreReadRequest): AsyncIterable<SessionRecord>;
  reconcile(request: ReconcileRequest): Promise<ReconcileReceipt>;
  delete(request: StoreDeleteRequest): Promise<DeleteReceipt>;
}

export interface ResourceLimits {
  elapsedMs: number;
  modelCalls: number;
  toolCalls: number;
  inputTokens: number;
  outputTokens: number;
  bytesRead: number;
  cancellationGraceMs: number;
  eventQueueBytes: number;
  commandOutputBytes: number;
  repairAttempts: number;
}

export type Ownership = "borrowed" | "owned";

export type ApprovalKind =
  | "change.apply"
  | "change.recover"
  | "command.execute";

export type ApprovalDecision =
  | { decision: "approve_once" }
  | { decision: "deny"; reason?: string };

export interface SimulatedApprovalPayload {
  summary: string;
  effect: Readonly<Record<string, string>>;
}

export interface ApprovalRequest {
  schemaVersion: 1;
  id: string;
  operationId: string;
  sessionId: string;
  runId: string;
  kind: ApprovalKind;
  payloadDigest: string;
  payload: SimulatedApprovalPayload;
  createdAt: string;
  expiresAt: string;
}

export interface ApprovalResponseReceipt {
  schemaVersion: 1;
  requestId: string;
  decision: ApprovalDecision["decision"];
  resolvedAt: string;
  duplicate: boolean;
}

export interface AdapterOwnership {
  provider: Ownership;
  workspace: Ownership;
  store: Ownership;
  executor: Ownership;
}

export interface AssistantOptions {
  provider: ProviderAdapter;
  workspace: WorkspaceAdapter;
  executor?: ExecutorAdapter;
  store?: SessionStore;
  limits?: Partial<ResourceLimits>;
  ownership?: Partial<AdapterOwnership>;
}

export interface CreateSessionInput {
  workspaceId: string;
  metadata?: Readonly<Record<string, string>>;
}

export interface StartRunInput {
  input: string;
  conversation?: readonly ConversationMessage[];
  signal?: AbortSignal;
  limits?: Partial<ResourceLimits>;
  metadata?: Readonly<Record<string, string>>;
  context?: RepositoryContextOptions;
  editing?: EditingRunOptions;
  execution?: ExecutionRunOptions;
  recovery?: RecoveryRunOptions;
}

export interface ConversationMessage {
  role: "user" | "assistant";
  content: string;
}

export interface EditingRunOptions {
  mode: "preview" | "apply";
  approvalExpiresMs?: number;
}

export interface ExecutionRunOptions {
  approvalExpiresMs?: number;
}

export interface RecoveryRunOptions {
  reference: ChangeRecoveryReference;
  approvalExpiresMs?: number;
}

export interface RepositoryContextOptions {
  hints?: readonly HostContextHint[];
  limits?: Partial<ContextSelectionLimits>;
}

export type RunStatus = "completed" | "failed" | "cancelled" | "denied";

export interface UsageSummary {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cachedInputTokens?: number;
  thoughtTokens?: number;
}

export interface RunResult {
  schemaVersion: 1;
  sessionId: string;
  runId: string;
  status: RunStatus;
  summary: string;
  references: readonly ContextReference[];
  changes: readonly ChangeResult[];
  recoveries: readonly WorkspaceRecoverChangeReceipt[];
  commands: readonly CommandResult[];
  usage: UsageSummary;
  warnings: readonly string[];
  error?: SerializedSdkError;
}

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

export type RunEvent =
  | EventBase<"run.started", Readonly<Record<string, never>>>
  | EventBase<"provider.disclosed", ProviderDisclosure>
  | EventBase<
      "context.selected",
      {
        references: readonly ContextReference[];
        budget: ContextBudgetSummary;
        omissions: readonly ContextOmission[];
        truncated: boolean;
      }
    >
  | EventBase<"message.delta", { text: string }>
  | EventBase<"message.completed", { text: string }>
  | EventBase<"patch.proposed", { proposal: ChangeProposal }>
  | EventBase<"patch.applied", { receipt: WorkspaceApplyChangeReceipt }>
  | EventBase<"patch.recovered", { receipt: WorkspaceRecoverChangeReceipt }>
  | EventBase<"command.proposed", { preview: CommandPreview }>
  | EventBase<"command.output", { chunk: CommandOutputChunk }>
  | EventBase<"command.completed", { receipt: ExecutionReceipt }>
  | EventBase<"usage.updated", UsageSummary>
  | EventBase<"approval.requested", ApprovalRequest>
  | EventBase<
      "approval.resolved",
      {
        requestId: string;
        decision: ApprovalDecision["decision"] | "expired" | "revoked";
      }
    >
  | EventBase<"approval.expired", { requestId: string }>
  | EventBase<
      "output.truncated",
      {
        family: "message.delta" | "message.completed" | "command.output";
        omittedBytes: number;
      }
    >
  | EventBase<"run.completed", { summary: string }>
  | EventBase<"run.failed", { error: SerializedSdkError }>
  | EventBase<"run.denied", { error: SerializedSdkError }>
  | EventBase<"run.cancelled", { reason?: string }>;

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

export interface Session extends AsyncDisposable {
  readonly id: string;
  readonly workspaceId: string;
  start(input: StartRunInput): RunHandle;
  history(): AsyncIterable<SessionRecord>;
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

export interface Assistant extends AsyncDisposable {
  createSession(input: CreateSessionInput): Promise<Session>;
  dispose(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}
