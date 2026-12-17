import { SdkError } from "./errors.js";
import type {
  ApprovalDecision,
  ApprovalKind,
  ApprovalRequest,
  ApprovalResponseReceipt,
  SimulatedApprovalPayload,
} from "./types.js";

export type ApprovalOutcome = "approved" | "denied" | "expired" | "revoked";

export interface ApprovalTransition {
  request: ApprovalRequest;
  outcome: ApprovalOutcome;
  decision: ApprovalDecision["decision"] | "expired" | "revoked";
}

interface ApprovalState {
  request: ApprovalRequest;
  outcome: Promise<ApprovalOutcome>;
  resolve: (outcome: ApprovalOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
  resolvedOutcome?: ApprovalOutcome;
  decision?: ApprovalDecision;
  receipt?: ApprovalResponseReceipt;
}

function canonicalize(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalize(entry)).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function createApprovalRequest(input: {
  operationId: string;
  sessionId: string;
  runId: string;
  kind: ApprovalKind;
  payload: SimulatedApprovalPayload;
  expiresInMs: number;
}): Promise<ApprovalRequest> {
  if (
    input.operationId.length === 0 ||
    (input.kind !== "change.apply" &&
      input.kind !== "change.recover" &&
      input.kind !== "command.execute") ||
    typeof input.payload !== "object" ||
    input.payload === null ||
    typeof input.payload.summary !== "string" ||
    typeof input.payload.effect !== "object" ||
    input.payload.effect === null ||
    Object.values(input.payload.effect).some(
      (value) => typeof value !== "string",
    ) ||
    !Number.isSafeInteger(input.expiresInMs) ||
    input.expiresInMs < 1
  ) {
    throw new SdkError(
      "PROVIDER_INVALID_RESPONSE",
      "Provider supplied an invalid approval operation.",
    );
  }
  const created = Date.now();
  const payload = Object.freeze({
    summary: input.payload.summary,
    effect: Object.freeze({ ...input.payload.effect }),
  });
  const payloadDigest = await sha256(
    canonicalize({
      schemaVersion: 1,
      operationId: input.operationId,
      sessionId: input.sessionId,
      runId: input.runId,
      kind: input.kind,
      payload,
    }),
  );

  return Object.freeze({
    schemaVersion: 1,
    id: globalThis.crypto.randomUUID(),
    operationId: input.operationId,
    sessionId: input.sessionId,
    runId: input.runId,
    kind: input.kind,
    payloadDigest,
    payload,
    createdAt: new Date(created).toISOString(),
    expiresAt: new Date(created + input.expiresInMs).toISOString(),
  });
}

export class ApprovalStateMachine {
  readonly #states = new Map<string, ApprovalState>();
  readonly #onTransition: (transition: ApprovalTransition) => void;

  constructor(onTransition: (transition: ApprovalTransition) => void) {
    this.#onTransition = onTransition;
  }

  add(request: ApprovalRequest): Promise<ApprovalOutcome> {
    let resolve!: (outcome: ApprovalOutcome) => void;
    const outcome = new Promise<ApprovalOutcome>((settle) => {
      resolve = settle;
    });
    const delay = Math.max(0, Date.parse(request.expiresAt) - Date.now());
    const state: ApprovalState = {
      request,
      outcome,
      resolve,
      timer: setTimeout(() => this.#expire(request.id), delay),
    };
    this.#states.set(request.id, state);
    return outcome;
  }

  async respond(
    requestId: string,
    decision: ApprovalDecision,
  ): Promise<ApprovalResponseReceipt> {
    if (typeof decision !== "object" || decision === null) {
      throw new SdkError("APPROVAL_INVALID", "Approval decision is invalid.");
    }
    const state = this.#states.get(requestId);
    if (state === undefined) {
      throw new SdkError("APPROVAL_INVALID", "Approval request is unknown.");
    }
    if (state.resolvedOutcome !== undefined) {
      if (state.resolvedOutcome === "expired") {
        throw new SdkError("APPROVAL_EXPIRED", "Approval request expired.");
      }
      if (state.decision !== undefined && state.receipt !== undefined) {
        if (canonicalize(state.decision) === canonicalize(decision)) {
          return { ...state.receipt, duplicate: true };
        }
        throw new SdkError(
          "APPROVAL_ALREADY_RESOLVED",
          "Approval request already has a different decision.",
        );
      }
      throw new SdkError("APPROVAL_INVALID", "Approval request is revoked.");
    }
    if (Date.now() >= Date.parse(state.request.expiresAt)) {
      this.#resolve(state, "expired", "expired");
      throw new SdkError("APPROVAL_EXPIRED", "Approval request expired.");
    }
    if (decision.decision !== "approve_once" && decision.decision !== "deny") {
      throw new SdkError("APPROVAL_INVALID", "Approval decision is invalid.");
    }

    const outcome =
      decision.decision === "approve_once" ? "approved" : "denied";
    const receipt: ApprovalResponseReceipt = Object.freeze({
      schemaVersion: 1,
      requestId,
      decision: decision.decision,
      resolvedAt: new Date().toISOString(),
      duplicate: false,
    });
    state.decision = Object.freeze({ ...decision });
    state.receipt = receipt;
    this.#resolve(state, outcome, decision.decision);
    return receipt;
  }

  revokeAll(): void {
    for (const state of this.#states.values()) {
      if (state.resolvedOutcome === undefined) {
        this.#resolve(state, "revoked", "revoked");
      }
    }
  }

  #expire(requestId: string): void {
    const state = this.#states.get(requestId);
    if (state !== undefined && state.resolvedOutcome === undefined) {
      this.#resolve(state, "expired", "expired");
    }
  }

  #resolve(
    state: ApprovalState,
    outcome: ApprovalOutcome,
    decision: ApprovalTransition["decision"],
  ): void {
    clearTimeout(state.timer);
    state.resolvedOutcome = outcome;
    state.resolve(outcome);
    this.#onTransition({ request: state.request, outcome, decision });
  }
}
