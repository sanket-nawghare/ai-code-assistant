import type {
  ApprovalDecision,
  ApprovalRequest,
  ContextReference,
  RunResult,
} from "@ai-code-assistant/core";
import * as vscode from "vscode";
import {
  type ChatMode,
  type ChatOutboundMessage,
  parseChatInbound,
} from "./chat-protocol.js";

export type { ChatMode } from "./chat-protocol.js";
export const CHAT_VIEW_ID = "aiCodeAssistant.chat";

export interface ChatViewActions {
  submit?(prompt: string, mode: ChatMode): Promise<void> | void;
  cancel?(): Promise<void> | void;
  newChat?(): Promise<void> | void;
  setApiKey?(): Promise<void> | void;
  fileQuery?(query: string): Promise<readonly string[]> | readonly string[];
  openReference?(input: {
    path: string;
    startLine: number;
    endLine: number;
  }): Promise<void> | void;
}

export class ChatViewProvider implements vscode.WebviewViewProvider {
  #view: vscode.WebviewView | undefined;
  readonly #history: ChatOutboundMessage[] = [];
  #historyBytes = 0;
  readonly #approvals = new Map<string, (decision: ApprovalDecision) => void>();

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly actions: ChatViewActions = {},
  ) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.#view = view;
    const mediaRoot = vscode.Uri.joinPath(this.extensionUri, "media");
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [mediaRoot],
    };
    view.webview.html = this.#html(view.webview, mediaRoot);
    view.webview.onDidReceiveMessage((value) => void this.#receive(value));
    view.onDidDispose(() => {
      if (this.#view === view) this.#view = undefined;
      for (const resolve of this.#approvals.values())
        resolve({ decision: "deny", reason: "Chat view closed" });
      this.#approvals.clear();
    });
  }

  async reveal(mode?: ChatMode): Promise<void> {
    await vscode.commands.executeCommand(`${CHAT_VIEW_ID}.focus`);
    if (mode) this.post({ type: "setMode", mode });
  }
  newChat(): void {
    for (const resolve of this.#approvals.values())
      resolve({ decision: "deny", reason: "Started a new chat" });
    this.#approvals.clear();
    this.post({ type: "newChat" });
  }
  beginTurn(prompt: string, mode: ChatMode, context: string): void {
    this.post({ type: "turnStarted", prompt, mode, context });
  }
  append(text: string): void {
    this.post({ type: "delta", text });
  }
  progress(message: string): void {
    this.post({ type: "progress", message });
  }
  reference(reference: ContextReference): void {
    this.post({
      type: "reference",
      path: reference.resource.path,
      startLine: reference.startLine,
      endLine: reference.endLine,
      status: reference.status,
    });
  }
  status(status: string): void {
    this.post({ type: "status", status });
  }
  result(result: RunResult): void {
    this.post({
      type: "result",
      status: result.status,
      summary: result.summary,
      ...(result.error ? { error: result.error.message } : {}),
    });
  }
  error(message: string): void {
    this.post({ type: "hostError", message });
  }
  requestApproval(
    request: ApprovalRequest,
    intent: "preview" | "apply" | "execute" = "execute",
  ): Promise<ApprovalDecision> {
    return new Promise((resolve) => {
      this.#approvals.set(request.id, resolve);
      this.post({ type: "approvalRequested", request, intent });
    });
  }

  post(message: ChatOutboundMessage): void {
    if (message.type === "newChat") {
      this.#history.length = 0;
      this.#historyBytes = 0;
    } else if (
      message.type !== "setMode" &&
      message.type !== "status" &&
      message.type !== "approvalRequested" &&
      message.type !== "approvalResolved" &&
      message.type !== "approvalRejected" &&
      message.type !== "fileSuggestions"
    ) {
      const bytes = Buffer.byteLength(JSON.stringify(message));
      this.#history.push(message);
      this.#historyBytes += bytes;
      while (this.#history.length > 300 || this.#historyBytes > 262_144) {
        const removed = this.#history.shift();
        if (removed)
          this.#historyBytes -= Buffer.byteLength(JSON.stringify(removed));
      }
    }
    void this.#view?.webview.postMessage(message);
  }

  async #receive(value: unknown): Promise<void> {
    const message = parseChatInbound(value);
    if (!message) return;
    switch (message.type) {
      case "submit":
        await this.actions.submit?.(message.prompt, message.mode);
        break;
      case "cancel":
        await this.actions.cancel?.();
        break;
      case "newChat":
        await this.actions.newChat?.();
        break;
      case "setApiKey":
        await this.actions.setApiKey?.();
        break;
      case "fileQuery": {
        const paths = (await this.actions.fileQuery?.(message.query)) ?? [];
        this.post({ type: "fileSuggestions", query: message.query, paths });
        break;
      }
      case "ready":
        for (const historical of this.#history)
          void this.#view?.webview.postMessage(historical);
        break;
      case "openReference":
        await this.actions.openReference?.(message);
        break;
      case "approval": {
        const resolve = this.#approvals.get(message.id);
        if (!resolve) {
          this.post({
            type: "approvalRejected",
            id: message.id,
            message: "This approval is no longer pending.",
          });
          return;
        }
        this.#approvals.delete(message.id);
        resolve(
          message.decision === "approve_once"
            ? { decision: "approve_once" }
            : { decision: "deny", reason: "Denied in sidebar chat" },
        );
        this.post({
          type: "approvalResolved",
          id: message.id,
          decision: message.decision,
        });
        break;
      }
    }
  }

  #html(webview: vscode.Webview, mediaRoot: vscode.Uri): string {
    const styles = webview.asWebviewUri(
      vscode.Uri.joinPath(mediaRoot, "chat.css"),
    );
    const script = webview.asWebviewUri(
      vscode.Uri.joinPath(mediaRoot, "chat.js"),
    );
    return `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource};">
<link rel="stylesheet" href="${styles}"><title>AI Code Assistant</title></head>
<body><div class="app" id="app"><header><strong>AI Code Assistant</strong><button class="icon" id="new-chat" title="Start a new chat" aria-label="Start a new chat">＋</button></header>
<main id="conversation" aria-live="polite"><section class="welcome" id="welcome"><h2>Work with your repository</h2><p>Type <code>@</code> to reference a workspace file.</p><button id="set-key">Set Gemini API key</button></section></main>
<footer><label class="sr" for="prompt">Message</label><div class="composer"><textarea id="prompt" placeholder="Ask about this workspace… Use @ to add files"></textarea><div id="file-suggestions" class="suggestions" role="listbox" aria-label="Workspace files" hidden></div></div>
<div class="actions"><select id="mode" aria-label="Workflow"><option value="question">Ask</option><option value="preview">Preview edit</option><option value="apply">Apply reviewed edit</option><option value="validate">Validate</option></select><button class="stop" id="stop">Stop</button><button id="send">Send</button></div></footer></div>
<script src="${script}"></script></body></html>`;
  }
}
