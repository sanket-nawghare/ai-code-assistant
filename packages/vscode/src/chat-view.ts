import { randomBytes } from "node:crypto";
import type {
  ApprovalDecision,
  ApprovalRequest,
  ContextReference,
  RunResult,
} from "@ai-code-assistant/core";
import * as vscode from "vscode";

export const CHAT_VIEW_ID = "aiCodeAssistant.chat";
export type ChatMode = "question" | "preview" | "apply" | "validate";
export type ChatInboundMessage =
  | { type: "submit"; prompt: string; mode: ChatMode }
  | { type: "cancel" | "newChat" | "setApiKey" | "ready" }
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
  | { type: "approvalRequested"; request: ApprovalRequest }
  | { type: "status"; status: string }
  | {
      type: "result";
      status: RunResult["status"];
      summary: string;
      error?: string;
    }
  | { type: "hostError"; message: string };

export interface ChatViewActions {
  submit?(prompt: string, mode: ChatMode): Promise<void> | void;
  cancel?(): Promise<void> | void;
  newChat?(): Promise<void> | void;
  setApiKey?(): Promise<void> | void;
  openReference?(input: {
    path: string;
    startLine: number;
    endLine: number;
  }): Promise<void> | void;
}

const MODES = new Set<ChatMode>(["question", "preview", "apply", "validate"]);
export function parseChatInbound(
  value: unknown,
): ChatInboundMessage | undefined {
  if (!value || typeof value !== "object") return undefined;
  const message = value as Record<string, unknown>;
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

export class ChatViewProvider implements vscode.WebviewViewProvider {
  #view: vscode.WebviewView | undefined;
  readonly #history: ChatOutboundMessage[] = [];
  #historyBytes = 0;
  readonly #approvals = new Map<string, (decision: ApprovalDecision) => void>();
  constructor(private readonly actions: ChatViewActions = {}) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.#view = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = this.#html(view.webview);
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
  requestApproval(request: ApprovalRequest): Promise<ApprovalDecision> {
    this.post({ type: "approvalRequested", request });
    return new Promise((resolve) => this.#approvals.set(request.id, resolve));
  }
  post(message: ChatOutboundMessage): void {
    if (message.type === "newChat") {
      this.#history.length = 0;
      this.#historyBytes = 0;
    } else if (
      message.type !== "setMode" &&
      message.type !== "status" &&
      message.type !== "approvalRequested"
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
      case "ready":
        for (const historical of this.#history)
          void this.#view?.webview.postMessage(historical);
        break;
      case "openReference":
        await this.actions.openReference?.(message);
        break;
      case "approval": {
        const resolve = this.#approvals.get(message.id);
        if (!resolve) return;
        this.#approvals.delete(message.id);
        resolve(
          message.decision === "approve_once"
            ? { decision: "approve_once" }
            : { decision: "deny", reason: "Denied in sidebar chat" },
        );
      }
    }
  }

  #html(webview: vscode.Webview): string {
    const nonce = randomBytes(18).toString("base64");
    return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';"><title>AI Code Assistant</title>
<style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;color:var(--vscode-foreground);background:var(--vscode-sideBar-background);font:var(--vscode-font-size)/1.45 var(--vscode-font-family)}.app{height:100vh;display:grid;grid-template-rows:auto 1fr auto}header{display:flex;align-items:center;justify-content:space-between;padding:9px 10px;border-bottom:1px solid var(--vscode-sideBar-border,var(--vscode-widget-border))}header strong{font-size:12px}.icon{color:var(--vscode-foreground);background:transparent;padding:4px 7px}.icon:hover{background:var(--vscode-toolbar-hoverBackground)}button{color:var(--vscode-button-foreground);background:var(--vscode-button-background);border:0;border-radius:3px;padding:6px 10px;cursor:pointer}button:hover{background:var(--vscode-button-hoverBackground)}button:disabled{opacity:.55;cursor:default}main{overflow:auto;padding:12px}.welcome{max-width:340px;margin:12vh auto 0;text-align:center;color:var(--vscode-descriptionForeground)}.welcome h2{color:var(--vscode-foreground);font-size:16px}.turn{margin:0 0 16px}.bubble{white-space:pre-wrap;overflow-wrap:anywhere;border-radius:7px;padding:9px 10px}.user{background:var(--vscode-textBlockQuote-background);border:1px solid var(--vscode-textBlockQuote-border)}.assistant{padding-left:0}.meta{color:var(--vscode-descriptionForeground);font-size:11px;margin:4px 2px}.progress{color:var(--vscode-descriptionForeground);border-left:2px solid var(--vscode-progressBar-background);padding:3px 7px;margin:5px 0}.refs{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}.ref{color:var(--vscode-textLink-foreground);background:var(--vscode-badge-background);padding:3px 6px;font-size:11px}.approval{border:1px solid var(--vscode-inputValidation-warningBorder);background:var(--vscode-inputValidation-warningBackground);padding:9px;margin-top:8px;border-radius:5px}.approval .actions{justify-content:flex-end}.deny,.stop{color:var(--vscode-foreground);background:var(--vscode-button-secondaryBackground)}.result{margin-top:8px;padding:7px;border:1px solid var(--vscode-widget-border);border-radius:4px}.failed{border-color:var(--vscode-inputValidation-errorBorder)}footer{padding:9px;border-top:1px solid var(--vscode-sideBar-border,var(--vscode-widget-border))}textarea{width:100%;min-height:72px;max-height:220px;resize:vertical;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,transparent);border-radius:5px;padding:8px;font:inherit}textarea:focus,button:focus,select:focus{outline:1px solid var(--vscode-focusBorder);outline-offset:1px}.actions{display:flex;align-items:center;gap:7px;margin-top:7px}.actions select{margin-right:auto;color:var(--vscode-dropdown-foreground);background:var(--vscode-dropdown-background);border:1px solid var(--vscode-dropdown-border);padding:5px}.stop{display:none}.running .stop{display:block}.running #send{display:none}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}</style></head>
<body><div class="app" id="app"><header><strong>AI Code Assistant</strong><button class="icon" id="new-chat" title="Start a new chat" aria-label="Start a new chat">＋</button></header><main id="conversation" aria-live="polite"><section class="welcome" id="welcome"><h2>Work with your repository</h2><p>Ask questions, review edits, and run approved validation without leaving VS Code.</p><button id="set-key">Set Gemini API key</button></section></main><footer><label class="sr" for="prompt">Message</label><textarea id="prompt" placeholder="Ask about this workspace…"></textarea><div class="actions"><select id="mode" aria-label="Workflow"><option value="question">Ask</option><option value="preview">Preview edit</option><option value="apply">Apply reviewed edit</option><option value="validate">Validate</option></select><button class="stop" id="stop">Stop</button><button id="send">Send</button></div></footer></div>
<script nonce="${nonce}">(()=>{const vscode=acquireVsCodeApi(),app=document.getElementById('app'),conversation=document.getElementById('conversation'),welcome=document.getElementById('welcome'),prompt=document.getElementById('prompt'),mode=document.getElementById('mode'),send=document.getElementById('send');let assistant,refs,active=false;const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node};const scroll=()=>conversation.scrollTop=conversation.scrollHeight;function clear(){conversation.replaceChildren(welcome);welcome.hidden=false;assistant=undefined;refs=undefined;active=false;app.classList.remove('running');prompt.disabled=false;prompt.focus()}function begin(m){welcome.hidden=true;const turn=el('section','turn');turn.append(el('div','bubble user',m.prompt),el('div','meta',m.mode+' · '+m.context));assistant=el('div','bubble assistant','');refs=el('div','refs');turn.append(assistant,refs);conversation.append(turn);active=true;app.classList.add('running');prompt.disabled=true;scroll()}function submit(){const value=prompt.value.trim();if(!value||active)return;vscode.postMessage({type:'submit',prompt:value,mode:mode.value});prompt.value=''}document.getElementById('new-chat').addEventListener('click',()=>{vscode.postMessage({type:'newChat'});clear()});document.getElementById('set-key').addEventListener('click',()=>vscode.postMessage({type:'setApiKey'}));send.addEventListener('click',submit);document.getElementById('stop').addEventListener('click',()=>vscode.postMessage({type:'cancel'}));prompt.addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();submit()}});addEventListener('message',event=>{const m=event.data;if(!m||typeof m.type!=='string')return;if(m.type==='newChat')clear();else if(m.type==='setMode')mode.value=m.mode;else if(m.type==='turnStarted')begin(m);else if(m.type==='delta'&&assistant){assistant.append(document.createTextNode(m.text));scroll()}else if(m.type==='progress'&&assistant){assistant.parentElement.insertBefore(el('div','progress',m.message),refs);scroll()}else if(m.type==='reference'&&refs){const b=el('button','ref',m.path+':'+m.startLine);b.addEventListener('click',()=>vscode.postMessage({type:'openReference',path:m.path,startLine:m.startLine,endLine:m.endLine}));refs.append(b)}else if(m.type==='approvalRequested'&&assistant){const card=el('div','approval');card.append(el('strong','',m.request.payload.summary));const actions=el('div','actions'),deny=el('button','deny','Deny'),approve=el('button','','Approve once');const decide=decision=>{vscode.postMessage({type:'approval',id:m.request.id,decision});approve.disabled=deny.disabled=true};deny.addEventListener('click',()=>decide('deny'));approve.addEventListener('click',()=>decide('approve_once'));actions.append(deny,approve);card.append(actions);assistant.parentElement.insertBefore(card,refs);scroll()}else if(m.type==='status'){active=m.status==='running'||m.status==='waiting';app.classList.toggle('running',active)}else if(m.type==='result'){const box=el('div','result '+(m.status==='completed'?'':'failed'),m.error||m.summary);assistant?.parentElement.append(box);active=false;app.classList.remove('running');prompt.disabled=false;prompt.focus();scroll()}else if(m.type==='hostError'){conversation.append(el('div','result failed',m.message));active=false;app.classList.remove('running');prompt.disabled=false;scroll()}});prompt.focus()})();</script></body></html>`;
  }
}
