export type SdkErrorCode =
  | "INVALID_CONFIGURATION"
  | "INVALID_INPUT"
  | "UNSUPPORTED_CAPABILITY"
  | "ASSISTANT_DISPOSED"
  | "SESSION_CLOSED"
  | "RUN_ALREADY_ACTIVE"
  | "EVENT_STREAM_ALREADY_CONSUMED"
  | "RESOURCE_LIMIT_EXCEEDED"
  | "PROVIDER_AUTHENTICATION"
  | "PROVIDER_RATE_LIMIT"
  | "PROVIDER_TIMEOUT"
  | "PROVIDER_UNAVAILABLE"
  | "PROVIDER_INVALID_RESPONSE"
  | "APPROVAL_DENIED"
  | "APPROVAL_EXPIRED"
  | "APPROVAL_INVALID"
  | "APPROVAL_ALREADY_RESOLVED"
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
}

export interface WorkspaceCapabilities {
  contractVersion: 1;
  read: boolean;
  write: boolean;
}

export interface ProviderRequest {
  sessionId: string;
  runId: string;
  input: string;
}

export type ProviderEvent =
  | { type: "text.delta"; text: string }
  | { type: "usage"; usage: Partial<UsageSummary> }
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
  stream(
    request: ProviderRequest,
    signal: AbortSignal,
  ): AsyncIterable<ProviderEvent>;
}

export interface WorkspaceAdapter extends DisposableAdapter {
  capabilities(workspaceId: string): Promise<WorkspaceCapabilities>;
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

export type ApprovalKind = "change.apply" | "command.execute";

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
}

export interface AssistantOptions {
  provider: ProviderAdapter;
  workspace: WorkspaceAdapter;
  limits?: Partial<ResourceLimits>;
  ownership?: Partial<AdapterOwnership>;
}

export interface CreateSessionInput {
  workspaceId: string;
  metadata?: Readonly<Record<string, string>>;
}

export interface StartRunInput {
  input: string;
  signal?: AbortSignal;
  limits?: Partial<ResourceLimits>;
  metadata?: Readonly<Record<string, string>>;
}

export type RunStatus = "completed" | "failed" | "cancelled" | "denied";

export interface UsageSummary {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface RunResult {
  schemaVersion: 1;
  sessionId: string;
  runId: string;
  status: RunStatus;
  summary: string;
  references: readonly never[];
  changes: readonly never[];
  commands: readonly never[];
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
  | EventBase<"message.delta", { text: string }>
  | EventBase<"message.completed", { text: string }>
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
      { family: "message.delta" | "message.completed"; omittedBytes: number }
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
  history(): AsyncIterable<never>;
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

export interface Assistant extends AsyncDisposable {
  createSession(input: CreateSessionInput): Promise<Session>;
  dispose(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}
