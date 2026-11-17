import { normalizeError, SdkError } from "./errors.js";
import { BoundedEventQueue } from "./event-queue.js";
import type {
  AdapterOwnership,
  Assistant,
  AssistantOptions,
  CreateSessionInput,
  ProviderAdapter,
  ResourceLimits,
  RunEvent,
  RunHandle,
  RunResult,
  Session,
  StartRunInput,
  WorkspaceAdapter,
} from "./types.js";

export const SDK_CONTRACT_VERSION = 1 as const;
export const RUN_EVENT_SCHEMA_VERSION = 1 as const;

const DEFAULT_LIMITS: ResourceLimits = Object.freeze({
  cancellationGraceMs: 1_000,
  eventQueueBytes: 64 * 1_024,
});

const DEFAULT_OWNERSHIP: AdapterOwnership = Object.freeze({
  provider: "borrowed",
  workspace: "borrowed",
});

function requireRecordOfStrings(
  value: Readonly<Record<string, string>> | undefined,
  field: string,
): void {
  if (value === undefined) return;
  if (
    typeof value !== "object" ||
    value === null ||
    Object.values(value).some((entry) => typeof entry !== "string")
  ) {
    throw new SdkError(
      "INVALID_INPUT",
      `${field} must contain only string values.`,
    );
  }
}

function requireAdapter(value: unknown, field: "provider" | "workspace"): void {
  if (typeof value !== "object" || value === null) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      `${field} adapter is required.`,
    );
  }
  const adapter = value as Record<string, unknown>;
  const requiredMethods =
    field === "provider" ? ["capabilities", "stream"] : ["capabilities"];
  if (
    typeof adapter.kind !== "string" ||
    adapter.kind.length === 0 ||
    requiredMethods.some((method) => typeof adapter[method] !== "function")
  ) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      `${field} adapter does not implement the required contract.`,
    );
  }
}

function validateOptions(options: AssistantOptions): void {
  if (typeof options !== "object" || options === null) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      "Assistant options are required.",
    );
  }
  requireAdapter(options.provider, "provider");
  requireAdapter(options.workspace, "workspace");

  for (const [name, value, allowZero] of [
    ["cancellationGraceMs", options.limits?.cancellationGraceMs, true],
    ["eventQueueBytes", options.limits?.eventQueueBytes, false],
  ] as const) {
    if (
      value !== undefined &&
      (!Number.isSafeInteger(value) || value < (allowZero ? 0 : 1))
    ) {
      throw new SdkError(
        "INVALID_CONFIGURATION",
        `${name} must be a ${allowZero ? "non-negative" : "positive"} safe integer.`,
      );
    }
  }
}

class FoundationRun implements RunHandle {
  readonly id = globalThis.crypto.randomUUID();
  readonly events: AsyncIterable<RunEvent>;
  readonly result: Promise<RunResult>;

  readonly #sessionId: string;
  readonly #provider: ProviderAdapter;
  readonly #input: StartRunInput;
  readonly #eventQueue: BoundedEventQueue<RunEvent>;
  readonly #abortController = new AbortController();
  readonly #onSettled: () => void;
  #resolveResult!: (result: RunResult) => void;
  #settled = false;
  #sequence = 0;
  #omittedBytes = 0;

  constructor(
    sessionId: string,
    provider: ProviderAdapter,
    input: StartRunInput,
    limits: ResourceLimits,
    onSettled: () => void,
  ) {
    this.#sessionId = sessionId;
    this.#provider = provider;
    this.#input = input;
    this.#onSettled = onSettled;
    this.#eventQueue = new BoundedEventQueue(limits.eventQueueBytes);
    this.events = this.#eventQueue;
    this.result = new Promise((resolve) => {
      this.#resolveResult = resolve;
    });

    if (input.signal !== undefined) {
      if (input.signal.aborted)
        this.#abortController.abort(input.signal.reason);
      else {
        input.signal.addEventListener(
          "abort",
          () => this.#abortController.abort(input.signal?.reason),
          { once: true },
        );
      }
    }
    this.#emitControl("run.started", {});
    queueMicrotask(() => void this.#execute());
  }

  async cancel(reason?: string): Promise<void> {
    this.#abortController.abort(reason);
    await this.result;
  }

  async #execute(): Promise<void> {
    if (this.#abortController.signal.aborted) {
      this.#finish("cancelled", "Run cancelled before provider invocation.");
      return;
    }

    let output = "";
    try {
      for await (const event of this.#provider.stream(
        {
          sessionId: this.#sessionId,
          runId: this.id,
          input: this.#input.input,
        },
        this.#abortController.signal,
      )) {
        if (this.#abortController.signal.aborted) break;
        if (event.type === "text.delta") {
          output += event.text;
          this.#emitData("message.delta", { text: event.text });
        }
      }
      if (this.#abortController.signal.aborted) {
        this.#finish("cancelled", "Run cancelled.");
      } else {
        this.#emitData("message.completed", { text: output });
        this.#finish("completed", output);
      }
    } catch (error) {
      if (this.#abortController.signal.aborted) {
        this.#finish("cancelled", "Run cancelled.");
      } else {
        const sdkError = normalizeError(error);
        this.#finish("failed", sdkError.message, sdkError);
      }
    }
  }

  #finish(
    status: RunResult["status"],
    summary: string,
    error?: SdkError,
  ): void {
    if (this.#settled) return;
    this.#settled = true;
    const result: RunResult = {
      schemaVersion: 1,
      sessionId: this.#sessionId,
      runId: this.id,
      status,
      summary,
      references: [],
      changes: [],
      commands: [],
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      warnings: [],
      ...(error === undefined ? {} : { error: error.toJSON() }),
    };

    this.#flushTruncation();
    if (status === "completed") {
      this.#emitControl("run.completed", { summary });
    } else if (status === "failed") {
      this.#emitControl("run.failed", {
        error:
          result.error ??
          new SdkError("INTERNAL_ERROR", "Run failed.").toJSON(),
      });
    } else {
      this.#emitControl("run.cancelled", { reason: summary });
    }
    this.#eventQueue.close();
    this.#resolveResult(result);
    this.#onSettled();
  }

  #event(type: RunEvent["type"], payload: RunEvent["payload"]): RunEvent {
    return {
      schemaVersion: 1,
      id: globalThis.crypto.randomUUID(),
      sessionId: this.#sessionId,
      runId: this.id,
      sequence: this.#sequence + 1,
      timestamp: new Date().toISOString(),
      type,
      payload,
    } as RunEvent;
  }

  #emitData<TType extends "message.delta" | "message.completed">(
    type: TType,
    payload: Extract<RunEvent, { type: TType }>["payload"],
  ): void {
    const outcome = this.#eventQueue.pushData(this.#event(type, payload));
    if (outcome.accepted) this.#sequence += 1;
    else this.#omittedBytes += outcome.bytes;
  }

  #emitControl<TType extends RunEvent["type"]>(
    type: TType,
    payload: Extract<RunEvent, { type: TType }>["payload"],
  ): void {
    this.#eventQueue.pushControl(this.#event(type, payload));
    this.#sequence += 1;
  }

  #flushTruncation(): void {
    if (this.#omittedBytes === 0) return;
    this.#emitControl("output.truncated", {
      family: "message.delta",
      omittedBytes: this.#omittedBytes,
    });
    this.#omittedBytes = 0;
  }
}

class FoundationSession implements Session {
  readonly id = globalThis.crypto.randomUUID();
  readonly workspaceId: string;
  readonly #provider: ProviderAdapter;
  readonly #limits: ResourceLimits;
  readonly #onClosed: () => void;
  #activeRun: FoundationRun | undefined;
  #closed = false;

  constructor(
    workspaceId: string,
    provider: ProviderAdapter,
    limits: ResourceLimits,
    onClosed: () => void,
  ) {
    this.workspaceId = workspaceId;
    this.#provider = provider;
    this.#limits = limits;
    this.#onClosed = onClosed;
  }

  start(input: StartRunInput): RunHandle {
    if (this.#closed) {
      throw new SdkError("SESSION_CLOSED", "Session is closed.");
    }
    if (this.#activeRun !== undefined) {
      throw new SdkError(
        "RUN_ALREADY_ACTIVE",
        "Only one run may be active in a session.",
      );
    }
    if (typeof input !== "object" || input === null) {
      throw new SdkError("INVALID_INPUT", "Run input is required.");
    }
    if (typeof input.input !== "string" || input.input.trim().length === 0) {
      throw new SdkError("INVALID_INPUT", "Run input must not be empty.");
    }
    requireRecordOfStrings(input.metadata, "Run metadata");

    const run = new FoundationRun(
      this.id,
      this.#provider,
      input,
      this.#limits,
      () => {
        if (this.#activeRun === run) this.#activeRun = undefined;
      },
    );
    this.#activeRun = run;
    return run;
  }

  async *history(): AsyncIterable<never> {}

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.#activeRun?.cancel("Session closed.");
    this.#onClosed();
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }
}

class FoundationAssistant implements Assistant {
  readonly #provider: ProviderAdapter;
  readonly #workspace: WorkspaceAdapter;
  readonly #limits: ResourceLimits;
  readonly #ownership: AdapterOwnership;
  readonly #sessions = new Set<FoundationSession>();
  #disposed = false;

  constructor(options: AssistantOptions) {
    this.#provider = options.provider;
    this.#workspace = options.workspace;
    this.#limits = { ...DEFAULT_LIMITS, ...options.limits };
    this.#ownership = { ...DEFAULT_OWNERSHIP, ...options.ownership };
  }

  async createSession(input: CreateSessionInput): Promise<Session> {
    if (this.#disposed) {
      throw new SdkError("ASSISTANT_DISPOSED", "Assistant is disposed.");
    }
    if (typeof input !== "object" || input === null) {
      throw new SdkError("INVALID_INPUT", "Session input is required.");
    }
    if (
      typeof input.workspaceId !== "string" ||
      input.workspaceId.trim().length === 0
    ) {
      throw new SdkError("INVALID_INPUT", "workspaceId must not be empty.");
    }
    requireRecordOfStrings(input.metadata, "Session metadata");

    const [providerCapabilities, workspaceCapabilities] = await Promise.all([
      this.#provider.capabilities(),
      this.#workspace.capabilities(input.workspaceId),
    ]);
    if (
      providerCapabilities.contractVersion !== SDK_CONTRACT_VERSION ||
      workspaceCapabilities.contractVersion !== SDK_CONTRACT_VERSION
    ) {
      throw new SdkError(
        "UNSUPPORTED_CAPABILITY",
        "An adapter contract version is unsupported.",
      );
    }

    let session: FoundationSession;
    session = new FoundationSession(
      input.workspaceId,
      this.#provider,
      this.#limits,
      () => this.#sessions.delete(session),
    );
    this.#sessions.add(session);
    return session;
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    await Promise.all([...this.#sessions].map((session) => session.close()));
    void this.#ownership;
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.dispose();
  }
}

export function createAssistant(options: AssistantOptions): Assistant {
  validateOptions(options);
  return new FoundationAssistant(options);
}
