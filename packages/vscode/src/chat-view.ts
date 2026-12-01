import { randomBytes } from "node:crypto";
import * as vscode from "vscode";

export const CHAT_VIEW_ID = "aiCodeAssistant.chat";

export class ChatViewProvider implements vscode.WebviewViewProvider {
  #view: vscode.WebviewView | undefined;

  resolveWebviewView(view: vscode.WebviewView): void {
    this.#view = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = this.#html(view.webview);
    view.onDidDispose(() => {
      if (this.#view === view) this.#view = undefined;
    });
  }

  async reveal(): Promise<void> {
    await vscode.commands.executeCommand(`${CHAT_VIEW_ID}.focus`);
  }

  newChat(): void {
    void this.#view?.webview.postMessage({ type: "newChat" });
  }

  #html(webview: vscode.Webview): string {
    const nonce = randomBytes(18).toString("base64");
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
  <title>AI Code Assistant</title>
  <style nonce="${nonce}">
    * { box-sizing: border-box; }
    body { margin: 0; color: var(--vscode-foreground); background: var(--vscode-sideBar-background); font: var(--vscode-font-size)/1.45 var(--vscode-font-family); }
    .app { min-height: 100vh; display: grid; grid-template-rows: auto 1fr auto; }
    header { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border-bottom: 1px solid var(--vscode-sideBar-border, var(--vscode-widget-border)); }
    header strong { font-size: 12px; letter-spacing: .02em; }
    button { color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 3px; padding: 6px 10px; cursor: pointer; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    .secondary { color: var(--vscode-foreground); background: transparent; }
    main { overflow: auto; padding: 16px 12px; }
    .welcome { max-width: 360px; margin: 15vh auto 0; text-align: center; color: var(--vscode-descriptionForeground); }
    .welcome h2 { color: var(--vscode-foreground); font-size: 16px; }
    footer { padding: 10px; border-top: 1px solid var(--vscode-sideBar-border, var(--vscode-widget-border)); }
    textarea { width: 100%; min-height: 76px; resize: vertical; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 5px; padding: 9px; font: inherit; }
    textarea:focus { outline: 1px solid var(--vscode-focusBorder); }
    .actions { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 8px; }
    select { color: var(--vscode-dropdown-foreground); background: var(--vscode-dropdown-background); border: 1px solid var(--vscode-dropdown-border); padding: 5px; }
  </style>
</head>
<body>
  <div class="app">
    <header><strong>AI Code Assistant</strong><button class="secondary" id="new-chat" title="Start a new chat">New chat</button></header>
    <main><section class="welcome"><h2>Work with your repository</h2><p>Ask questions, review edits, and run approved validation without leaving VS Code.</p></section></main>
    <footer>
      <label for="prompt">Message</label>
      <textarea id="prompt" placeholder="Ask about this workspace…" disabled></textarea>
      <div class="actions"><select aria-label="Workflow" disabled><option>Ask</option></select><button disabled>Send</button></div>
    </footer>
  </div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById('new-chat').addEventListener('click', () => vscode.postMessage({ type: 'newChat' }));
    addEventListener('message', event => { if (event.data?.type === 'newChat') vscode.setState({ turns: [] }); });
  </script>
</body>
</html>`;
  }
}
