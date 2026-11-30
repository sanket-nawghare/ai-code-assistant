import { SDK_CONTRACT_VERSION } from "@ai-code-assistant/core";
import * as vscode from "vscode";
import {
  CredentialVault,
  selectWorkspaceFolder,
  type WorkspaceSelectionHost,
} from "./configuration.js";
import { evaluateHostCapabilities } from "./capabilities.js";

export const VSCODE_BASELINE = "1.146.0" as const;

class ExtensionRuntime implements vscode.Disposable {
  readonly #credentials: CredentialVault;
  readonly #output = vscode.window.createOutputChannel("AI Code Assistant", {
    log: true,
  });
  readonly #status = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    90,
  );
  readonly #disposables: vscode.Disposable[] = [];
  #disposed = false;
  #cancelActive: (() => Promise<void>) | undefined;

  constructor(context: vscode.ExtensionContext) {
    this.#credentials = new CredentialVault(context.secrets);
  }

  register(): void {
    const register = (id: string, handler: () => unknown) => {
      this.#disposables.push(vscode.commands.registerCommand(id, handler));
    };
    register("aiCodeAssistant.ask", () => this.#prepareRun("question"));
    register("aiCodeAssistant.previewEdit", () => this.#prepareRun("preview"));
    register("aiCodeAssistant.applyEdit", () => this.#prepareRun("apply"));
    register("aiCodeAssistant.validate", () => this.#prepareRun("validate"));
    register("aiCodeAssistant.cancel", async () => {
      if (this.#cancelActive) await this.#cancelActive();
      else
        await vscode.window.showInformationMessage(
          "There is no active assistant run.",
        );
    });
    register("aiCodeAssistant.setApiKey", () => this.#setApiKey());
    register("aiCodeAssistant.clearApiKey", async () => {
      await this.#credentials.deleteGeminiApiKey();
      await vscode.window.showInformationMessage("Gemini API key removed.");
    });
    this.#disposables.push(this.#output);
    this.#status.name = "AI Code Assistant";
    this.#status.text = "$(sparkle) AI Assistant: Ready";
    this.#status.command = "aiCodeAssistant.ask";
    this.#status.tooltip = "Ask about the selected workspace";
    this.#status.show();
    this.#disposables.push(this.#status);
  }

  async #prepareRun(
    mode: "question" | "preview" | "apply" | "validate",
  ): Promise<void> {
    const folder = await selectWorkspaceFolder(this.#workspaceSelectionHost());
    if (!folder) {
      await vscode.window.showWarningMessage(
        "Open or select a workspace folder before starting the assistant.",
      );
      return;
    }
    const capabilities = evaluateHostCapabilities({
      trusted: vscode.workspace.isTrusted,
      scheme: folder.uri.scheme,
      ...(vscode.env.remoteName === undefined
        ? {}
        : { remoteName: vscode.env.remoteName }),
      workspaceFolderCount: vscode.workspace.workspaceFolders?.length ?? 0,
    });
    if (!capabilities.read) {
      await vscode.window.showWarningMessage(
        `AI Code Assistant is disabled: ${capabilities.reason}`,
      );
      return;
    }
    const key = await this.#credentials.getGeminiApiKey();
    if (!key) {
      const choice = await vscode.window.showWarningMessage(
        "Set a Gemini API key in VS Code Secret Storage before starting.",
        "Set API Key",
      );
      if (choice === "Set API Key") await this.#setApiKey();
      return;
    }
    this.#output.info(`${mode} command prepared for ${folder.uri.toString()}`);
    this.#output.show(true);
    await vscode.window.showInformationMessage(
      "AI Code Assistant host is ready. Editor run presentation is initializing.",
    );
  }

  async #setApiKey(): Promise<void> {
    const key = await vscode.window.showInputBox({
      title: "AI Code Assistant: Gemini API Key",
      prompt: "Stored in VS Code Secret Storage; never in workspace settings.",
      password: true,
      ignoreFocusOut: true,
      validateInput: (value) =>
        value.trim().length === 0 ? "API key must not be empty." : undefined,
    });
    if (key === undefined) return;
    await this.#credentials.setGeminiApiKey(key);
    await vscode.window.showInformationMessage(
      "Gemini API key stored securely.",
    );
  }

  #workspaceSelectionHost(): WorkspaceSelectionHost {
    return {
      folders: vscode.workspace.workspaceFolders,
      activeEditor: vscode.window.activeTextEditor,
      folderFor: (uri) => vscode.workspace.getWorkspaceFolder(uri),
      choose: (items) =>
        vscode.window.showQuickPick(items, {
          title: "Select the assistant workspace",
          placeHolder: "Each run is restricted to one workspace folder",
        }),
    };
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const disposable of this.#disposables.reverse()) disposable.dispose();
  }
}

let runtime: ExtensionRuntime | undefined;

export function activate(context: vscode.ExtensionContext): {
  sdkContractVersion: number;
  vscodeBaseline: string;
} {
  runtime = new ExtensionRuntime(context);
  runtime.register();
  context.subscriptions.push(runtime);
  return {
    sdkContractVersion: SDK_CONTRACT_VERSION,
    vscodeBaseline: VSCODE_BASELINE,
  };
}

export function deactivate(): void {
  runtime?.dispose();
  runtime = undefined;
}
