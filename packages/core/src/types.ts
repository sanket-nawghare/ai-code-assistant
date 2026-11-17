export type SdkErrorCode =
  | "INVALID_CONFIGURATION"
  | "INVALID_INPUT"
  | "UNSUPPORTED_CAPABILITY"
  | "ASSISTANT_DISPOSED"
  | "SESSION_CLOSED"
  | "RUN_ALREADY_ACTIVE"
  | "ADAPTER_FAILURE"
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
  cancellationGraceMs: number;
}

export type Ownership = "borrowed" | "owned";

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

export interface RunHandle {
  readonly id: string;
  readonly events: AsyncIterable<never>;
  readonly result: Promise<RunResult>;
  cancel(reason?: string): Promise<void>;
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
