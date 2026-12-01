import { createAssistant, SDK_CONTRACT_VERSION } from "@ai-code-assistant/core";
import {
  createGeminiProvider,
  DEFAULT_GEMINI_MODEL,
} from "@ai-code-assistant/provider-gemini";
import { openLocalSessionStore } from "@ai-code-assistant/storage-local";
import { openLocalWorkspace } from "@ai-code-assistant/workspace-local";
import * as vscode from "vscode";
import {
  CredentialVault,
  selectWorkspaceFolder,
  type WorkspaceSelectionHost,
} from "./configuration.js";
import { evaluateHostCapabilities } from "./capabilities.js";
import { buildEditorContextHints } from "./context-hints.js";
import { CHAT_VIEW_ID, ChatViewProvider } from "./chat-view.js";
import { showProposalDiffs } from "./editor-edits.js";
import { EditorWorkspaceAdapter } from "./editor-workspace.js";
import { presentRun } from "./presentation.js";
import { RunLifecycle } from "./run-lifecycle.js";
import { openSavedFileExecutor } from "./validation-policy.js";
import { VsCodeEditorBridge } from "./vscode-bridge.js";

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
  readonly #runs = new RunLifecycle();
  readonly #chat = new ChatViewProvider();
  #disposed = false;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.#credentials = new CredentialVault(context.secrets);
  }

  register(): void {
    const register = (id: string, handler: () => unknown) => {
      this.#disposables.push(vscode.commands.registerCommand(id, handler));
    };
    this.#disposables.push(
      vscode.window.registerWebviewViewProvider(CHAT_VIEW_ID, this.#chat, {
        webviewOptions: { retainContextWhenHidden: true },
      }),
    );
    register("aiCodeAssistant.openChat", () => this.#chat.reveal());
    register("aiCodeAssistant.newChat", async () => {
      await this.#chat.reveal();
      this.#chat.newChat();
    });
    register("aiCodeAssistant.ask", () => this.#prepareRun("question"));
    register("aiCodeAssistant.previewEdit", () => this.#prepareRun("preview"));
    register("aiCodeAssistant.applyEdit", () => this.#prepareRun("apply"));
    register("aiCodeAssistant.validate", () => this.#prepareRun("validate"));
    register("aiCodeAssistant.cancel", async () => {
      if (await this.#runs.cancel()) return;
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
    if (this.#runs.active) {
      await vscode.window.showWarningMessage(
        "An assistant run is already active.",
      );
      return;
    }
    const prompt = await vscode.window.showInputBox({
      title: `AI Code Assistant: ${mode}`,
      prompt: "Describe the repository question, change, or validation goal.",
      ignoreFocusOut: true,
    });
    if (!prompt?.trim()) return;
    await this.#run(folder, key, prompt.trim(), mode);
  }

  async #run(
    folder: vscode.WorkspaceFolder,
    apiKey: string,
    prompt: string,
    mode: "question" | "preview" | "apply" | "validate",
  ): Promise<void> {
    const bridge = new VsCodeEditorBridge(folder);
    let session:
      | Awaited<ReturnType<ReturnType<typeof createAssistant>["createSession"]>>
      | undefined;
    let assistant: ReturnType<typeof createAssistant> | undefined;
    let releaseRun: (() => void) | undefined;
    try {
      const local = await openLocalWorkspace({ root: folder.uri.fsPath });
      const workspace = new EditorWorkspaceAdapter(
        local.workspaceId,
        local,
        bridge,
        bridge,
      );
      const configuration = vscode.workspace.getConfiguration(
        "aiCodeAssistant",
        folder.uri,
      );
      const provider = createGeminiProvider({
        apiKey,
        model: configuration.get<string>("model", DEFAULT_GEMINI_MODEL),
      });
      const store = configuration.get<boolean>("persistSessions", false)
        ? await openLocalSessionStore({
            directory: vscode.Uri.joinPath(
              this.context.storageUri ?? this.context.globalStorageUri,
              "sessions",
            ).fsPath,
          })
        : undefined;
      const executorResult =
        mode === "validate"
          ? await openSavedFileExecutor({
              root: folder.uri.fsPath,
              workspaceId: local.workspaceId,
              buffers: bridge.list(),
            })
          : undefined;
      if (executorResult) this.#output.info(executorResult.policy.disclosure);
      assistant = createAssistant({
        provider,
        workspace,
        ...(store ? { store } : {}),
        ...(executorResult ? { executor: executorResult.executor } : {}),
        ownership: {
          provider: "owned",
          workspace: "owned",
          ...(store ? { store: "owned" } : {}),
          ...(executorResult ? { executor: "owned" } : {}),
        },
      });
      session = await assistant.createSession({
        workspaceId: local.workspaceId,
      });
      const activePath = vscode.window.activeTextEditor
        ? bridge.pathFor(vscode.window.activeTextEditor.document.uri)
        : undefined;
      const selections =
        activePath && vscode.window.activeTextEditor
          ? vscode.window.activeTextEditor.selections.map((selection) => ({
              path: activePath,
              startLine: selection.start.line + 1,
              endLine: selection.end.line + 1,
            }))
          : [];
      const diagnostics = vscode.languages
        .getDiagnostics()
        .flatMap(([uri, values]) => {
          const path = bridge.pathFor(uri);
          return path
            ? values.map((diagnostic) => ({
                path,
                startLine: diagnostic.range.start.line + 1,
                endLine: diagnostic.range.end.line + 1,
              }))
            : [];
        });
      const hints = buildEditorContextHints(local.workspaceId, {
        documents: bridge.list().map((buffer) => ({
          path: buffer.path,
          text: buffer.text,
          version: buffer.documentVersion,
        })),
        selections,
        diagnostics,
      });
      const run = session.start({
        input: prompt,
        context: { hints },
        ...(mode === "preview"
          ? { editing: { mode: "preview" as const } }
          : {}),
        ...(mode === "apply" ? { editing: { mode: "apply" as const } } : {}),
        ...(mode === "validate" ? { execution: {} } : {}),
      });
      releaseRun = this.#runs.begin((reason) => run.cancel(reason));
      this.#output.clear();
      this.#output.show(true);
      await presentRun(run, {
        setStatus: (status) => {
          this.#status.text = `$(sparkle) AI Assistant: ${status}`;
        },
        append: (text) => this.#output.append(text),
        progress: (message) => this.#output.info(message),
        showReference: (reference) =>
          this.#output.info(
            `Source ${reference.resource.path}:${reference.startLine}-${reference.endLine} [${reference.status}]`,
          ),
        showProposal: (proposal) =>
          showProposalDiffs(workspace, proposal, bridge),
        requestApproval: async (request) => {
          const choice = await vscode.window.showWarningMessage(
            `${request.payload.summary}\n\nApprove this exact ${request.kind} operation once?`,
            { modal: true },
            "Approve Once",
            "Deny",
          );
          return choice === "Approve Once"
            ? { decision: "approve_once" }
            : { decision: "deny", reason: "Denied in VS Code" };
        },
        showResult: (result) => {
          this.#output.info(`Run ${result.status}: ${result.summary}`);
          if (result.status === "completed")
            void vscode.window.showInformationMessage(result.summary);
          else
            void vscode.window.showErrorMessage(
              result.error?.message ?? result.summary,
            );
        },
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown editor host failure.";
      this.#output.error(message);
      this.#output.show(true);
      await vscode.window.showErrorMessage(`AI Code Assistant: ${message}`);
    } finally {
      releaseRun?.();
      await session?.close().catch(() => undefined);
      await assistant?.dispose().catch(() => undefined);
      bridge.dispose();
      this.#status.text = "$(sparkle) AI Assistant: Ready";
    }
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
    void this.#runs.dispose();
    for (const disposable of this.#disposables.reverse()) disposable.dispose();
  }

  async shutdown(): Promise<void> {
    await this.#runs.dispose();
    this.dispose();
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

export async function deactivate(): Promise<void> {
  await runtime?.shutdown();
  runtime = undefined;
}
