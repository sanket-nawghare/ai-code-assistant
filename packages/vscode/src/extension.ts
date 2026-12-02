import { createAssistant, SDK_CONTRACT_VERSION } from "@ai-code-assistant/core";
import {
  createGeminiProvider,
  DEFAULT_GEMINI_MODEL,
} from "@ai-code-assistant/provider-gemini";
import { openLocalSessionStore } from "@ai-code-assistant/storage-local";
import { openLocalWorkspace } from "@ai-code-assistant/workspace-local";
import { relative, sep } from "node:path";
import * as vscode from "vscode";
import {
  CredentialVault,
  selectWorkspaceFolder,
  type WorkspaceSelectionHost,
} from "./configuration.js";
import { evaluateHostCapabilities } from "./capabilities.js";
import { ConversationTranscript } from "./conversation.js";
import { buildEditorContextHints } from "./context-hints.js";
import { CHAT_VIEW_ID, type ChatMode, ChatViewProvider } from "./chat-view.js";
import { showProposalDiffs } from "./editor-edits.js";
import { EditorWorkspaceAdapter } from "./editor-workspace.js";
import { extractFileMentions } from "./file-mentions.js";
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
  readonly #conversation = new ConversationTranscript();
  readonly #chat: ChatViewProvider;
  #disposed = false;
  #lastFolder: vscode.WorkspaceFolder | undefined;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.#credentials = new CredentialVault(context.secrets);
    this.#chat = new ChatViewProvider(context.extensionUri, {
      submit: (prompt, mode) => this.#prepareRun(mode, prompt),
      cancel: () => this.#cancelRun(),
      newChat: async () => {
        await this.#runs.cancel("Started a new chat");
        this.#conversation.clear();
        this.#chat.newChat();
      },
      setApiKey: () => this.#setApiKey(),
      fileQuery: (query) => this.#suggestFiles(query),
      openReference: (input) => this.#openReference(input),
    });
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
      await this.#runs.cancel("Started a new chat");
      this.#conversation.clear();
      await this.#chat.reveal();
      this.#chat.newChat();
    });
    register("aiCodeAssistant.ask", () => this.#chat.reveal("question"));
    register("aiCodeAssistant.previewEdit", () => this.#chat.reveal("preview"));
    register("aiCodeAssistant.applyEdit", () => this.#chat.reveal("apply"));
    register("aiCodeAssistant.validate", () => this.#chat.reveal("validate"));
    register("aiCodeAssistant.cancel", () => this.#cancelRun());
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

  async #prepareRun(mode: ChatMode, prompt: string): Promise<void> {
    const folder = await selectWorkspaceFolder(this.#workspaceSelectionHost());
    if (!folder) {
      await vscode.window.showWarningMessage(
        "Open or select a workspace folder before starting the assistant.",
      );
      this.#chat.error("Open or select a workspace folder before starting.");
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
      this.#chat.error(`Workspace unavailable: ${capabilities.reason}`);
      return;
    }
    const key = await this.#credentials.getGeminiApiKey();
    if (!key) {
      const choice = await vscode.window.showWarningMessage(
        "Set a Gemini API key in VS Code Secret Storage before starting.",
        "Set API Key",
      );
      if (choice === "Set API Key") await this.#setApiKey();
      this.#chat.error(
        "A Gemini API key is required. Use Set API Key in chat.",
      );
      return;
    }
    if (this.#runs.active) {
      await vscode.window.showWarningMessage(
        "An assistant run is already active.",
      );
      this.#chat.error("An assistant run is already active. Stop it first.");
      return;
    }
    this.#lastFolder = folder;
    if (this.#conversation.bindWorkspace(folder.uri.toString())) {
      this.#chat.newChat();
      this.#chat.progress("Conversation reset for the selected workspace.");
    }
    await this.#run(folder, key, prompt, mode);
  }

  async #run(
    folder: vscode.WorkspaceFolder,
    apiKey: string,
    prompt: string,
    mode: ChatMode,
  ): Promise<void> {
    const bridge = new VsCodeEditorBridge(folder);
    const conversationGeneration = this.#conversation.generation;
    let streamedReply = "";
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
        ...(activePath ? { activeDocumentPath: activePath } : {}),
        referencedPaths: extractFileMentions(prompt),
      });
      const conversation = this.#conversation.snapshot();
      this.#chat.beginTurn(
        prompt,
        mode,
        `${folder.name} · ${bridge.list().length} open buffer(s) · ${selections.length} selection(s)`,
      );
      const run = session.start({
        input: prompt,
        ...(conversation.length === 0 ? {} : { conversation }),
        context: { hints },
        ...(mode === "preview"
          ? { editing: { mode: "preview" as const } }
          : {}),
        ...(mode === "apply" ? { editing: { mode: "apply" as const } } : {}),
        ...(mode === "validate" ? { execution: {} } : {}),
      });
      releaseRun = this.#runs.begin((reason) => run.cancel(reason));
      this.#output.clear();
      const result = await presentRun(run, {
        setStatus: (status) => {
          this.#status.text = `$(sparkle) AI Assistant: ${status}`;
          this.#chat.status(status);
        },
        append: (text) => {
          streamedReply += text;
          this.#output.append(text);
          this.#chat.append(text);
        },
        progress: (message) => {
          this.#output.info(message);
          this.#chat.progress(message);
        },
        showReference: (reference) => {
          this.#output.info(
            `Source ${reference.resource.path}:${reference.startLine}-${reference.endLine} [${reference.status}]`,
          );
          this.#chat.reference(reference);
        },
        showProposal: (proposal) =>
          showProposalDiffs(workspace, proposal, bridge),
        requestApproval: (request) =>
          this.#chat.requestApproval(
            request,
            request.kind === "command.execute"
              ? "execute"
              : mode === "apply"
                ? "apply"
                : "preview",
          ),
        showResult: (result) => {
          this.#output.info(`Run ${result.status}: ${result.summary}`);
          this.#chat.result(result);
        },
      });
      const visibleReply = streamedReply.trim();
      const conversationReply =
        visibleReply && visibleReply !== result.summary
          ? `${visibleReply}\n\nRun outcome: ${result.summary}`
          : result.summary;
      this.#conversation.appendTurn(
        prompt,
        conversationReply,
        conversationGeneration,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown editor host failure.";
      this.#output.error(message);
      if (this.#conversation.generation === conversationGeneration) {
        this.#chat.error(message);
        const visibleReply = streamedReply.trim();
        this.#conversation.appendTurn(
          prompt,
          visibleReply
            ? `${visibleReply}\n\nThe run failed: ${message}`
            : `The run failed: ${message}`,
          conversationGeneration,
        );
      }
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

  async #cancelRun(): Promise<void> {
    if (await this.#runs.cancel()) return;
    this.#chat.error("There is no active assistant run.");
  }

  async #openReference(input: {
    path: string;
    startLine: number;
    endLine: number;
  }): Promise<void> {
    const segments = input.path.replaceAll("\\", "/").split("/");
    if (
      !this.#lastFolder ||
      input.path.startsWith("/") ||
      segments.includes("..")
    ) {
      this.#chat.error("The source reference is outside the active workspace.");
      return;
    }
    const document = await vscode.workspace.openTextDocument(
      vscode.Uri.joinPath(this.#lastFolder.uri, ...segments),
    );
    const start = Math.max(0, input.startLine - 1);
    const end = Math.max(start, input.endLine - 1);
    await vscode.window.showTextDocument(document, {
      selection: new vscode.Range(start, 0, end, Number.MAX_SAFE_INTEGER),
      preserveFocus: false,
    });
  }

  async #suggestFiles(query: string): Promise<readonly string[]> {
    const activeFolder = vscode.window.activeTextEditor
      ? vscode.workspace.getWorkspaceFolder(
          vscode.window.activeTextEditor.document.uri,
        )
      : undefined;
    const folders = vscode.workspace.workspaceFolders ?? [];
    const folder =
      activeFolder ??
      this.#lastFolder ??
      (folders.length === 1 ? folders[0] : undefined);
    if (!folder) return [];

    const normalizedQuery = query.toLowerCase();
    const files = await vscode.workspace.findFiles(
      new vscode.RelativePattern(folder, "**/*"),
      undefined,
      2_000,
    );
    return files
      .map((uri) =>
        relative(folder.uri.fsPath, uri.fsPath).split(sep).join("/"),
      )
      .filter((path) => path.toLowerCase().includes(normalizedQuery))
      .sort((left, right) => {
        const leftStarts = left.toLowerCase().startsWith(normalizedQuery);
        const rightStarts = right.toLowerCase().startsWith(normalizedQuery);
        return leftStarts === rightStarts
          ? left.localeCompare(right)
          : leftStarts
            ? -1
            : 1;
      })
      .slice(0, 12);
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
