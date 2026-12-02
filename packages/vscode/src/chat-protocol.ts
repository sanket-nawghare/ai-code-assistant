import type { ApprovalRequest, RunResult } from "@ai-code-assistant/core";

export type ChatMode = "question" | "preview" | "apply" | "validate";
export type ChatInboundMessage =
  | { type: "submit"; prompt: string; mode: ChatMode }
  | { type: "cancel" | "newChat" | "setApiKey" | "ready" }
  | { type: "fileQuery"; query: string }
  | { type: "openReference"; path: string; startLine: number; endLine: number }
  | { type: "approval"; id: string; decision: "approve_once" | "deny" };
export type ChatOutboundMessage =
  | { type: "newChat" }
  | { type: "setMode"; mode: ChatMode }
  | { type: "turnStarted"; prompt: string; mode: ChatMode; context: string }
  | { type: "delta"; text: string }
  | { type: "progress"; message: string }
  | {
      type: "reference";
      path: string;
      startLine: number;
      endLine: number;
      status: string;
    }
  | {
      type: "approvalRequested";
      request: ApprovalRequest;
      intent: "preview" | "apply" | "execute";
    }
  | {
      type: "approvalResolved";
      id: string;
      decision: "approve_once" | "deny";
    }
  | { type: "approvalRejected"; id: string; message: string }
  | { type: "status"; status: string }
  | {
      type: "result";
      status: RunResult["status"];
      summary: string;
      error?: string;
    }
  | { type: "hostError"; message: string }
  | { type: "fileSuggestions"; query: string; paths: readonly string[] };

const MODES = new Set<ChatMode>(["question", "preview", "apply", "validate"]);
export function parseChatInbound(
  value: unknown,
): ChatInboundMessage | undefined {
  if (!value || typeof value !== "object") return undefined;
  const message = value as Record<string, unknown>;
  if (
    message.type === "fileQuery" &&
    typeof message.query === "string" &&
    message.query.length <= 200
  )
    return { type: "fileQuery", query: message.query };
  if (
    message.type === "cancel" ||
    message.type === "newChat" ||
    message.type === "setApiKey" ||
    message.type === "ready"
  )
    return { type: message.type };
  if (
    message.type === "submit" &&
    typeof message.prompt === "string" &&
    message.prompt.trim() &&
    MODES.has(message.mode as ChatMode)
  )
    return {
      type: "submit",
      prompt: message.prompt.trim().slice(0, 20_000),
      mode: message.mode as ChatMode,
    };
  if (
    message.type === "approval" &&
    typeof message.id === "string" &&
    (message.decision === "approve_once" || message.decision === "deny")
  )
    return { type: "approval", id: message.id, decision: message.decision };
  if (
    message.type === "openReference" &&
    typeof message.path === "string" &&
    Number.isInteger(message.startLine) &&
    Number.isInteger(message.endLine)
  )
    return {
      type: "openReference",
      path: message.path,
      startLine: Number(message.startLine),
      endLine: Number(message.endLine),
    };
  return undefined;
}
