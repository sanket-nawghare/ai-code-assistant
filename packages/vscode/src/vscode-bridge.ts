import { relative, sep } from "node:path";
import { createHash } from "node:crypto";
import { SdkError, type ChangeProposal } from "@ai-code-assistant/core";
import * as vscode from "vscode";
import type { NativeDiffHost } from "./editor-edits.js";
import type {
  EditorBufferHost,
  EditorBufferSnapshot,
  EditorEditHost,
} from "./editor-workspace.js";
import { saveAppliedFiles } from "./editor-save.js";

function relativeDocumentPath(
  folder: vscode.WorkspaceFolder,
  uri: vscode.Uri,
): string | undefined {
  if (uri.scheme !== "file") return undefined;
  const value = relative(folder.uri.fsPath, uri.fsPath);
  if (value === "" || value === ".." || value.startsWith(`..${sep}`))
    return undefined;
  return value.split(sep).join("/");
}

export class VsCodeEditorBridge
  implements EditorBufferHost, EditorEditHost, NativeDiffHost, vscode.Disposable
{
  readonly #reviewContent = new Map<string, string>();
  readonly #reviewEmitter = new vscode.EventEmitter<vscode.Uri>();
  readonly #registration: vscode.Disposable;
  readonly #timestamps = new Map<
    string,
    { version: number; timestamp: string }
  >();
  #reviewSequence = 0;

  constructor(private readonly folder: vscode.WorkspaceFolder) {
    this.#registration = vscode.workspace.registerTextDocumentContentProvider(
      "ai-code-assistant-review",
      {
        onDidChange: this.#reviewEmitter.event,
        provideTextDocumentContent: (uri) =>
          this.#reviewContent.get(uri.toString()) ?? "",
      },
    );
  }

  list(): readonly EditorBufferSnapshot[] {
    return vscode.workspace.textDocuments
      .map((document) => this.#snapshot(document))
      .filter((value): value is EditorBufferSnapshot => value !== undefined);
  }

  get(path: string): EditorBufferSnapshot | undefined {
    const document = vscode.workspace.textDocuments.find(
      (candidate) => relativeDocumentPath(this.folder, candidate.uri) === path,
    );
    return document ? this.#snapshot(document) : undefined;
  }

  pathFor(uri: vscode.Uri): string | undefined {
    return relativeDocumentPath(this.folder, uri);
  }

  async apply(proposal: ChangeProposal): Promise<boolean> {
    const edit = new vscode.WorkspaceEdit();
    for (const operation of proposal.operations) {
      const uri = vscode.Uri.joinPath(this.folder.uri, operation.resource.path);
      const openDocument = vscode.workspace.textDocuments.find(
        (candidate) => candidate.uri.toString() === uri.toString(),
      );
      if (operation.kind !== "create") {
        const document =
          openDocument ?? (await vscode.workspace.openTextDocument(uri));
        const bytes = Buffer.from(document.getText(), "utf8");
        const digest = createHash("sha256").update(bytes).digest("hex");
        const reviewed = operation.baseVersion.value;
        if (
          operation.baseVersion.byteLength !== bytes.byteLength ||
          (reviewed !== digest && !reviewed.endsWith(`:${digest}`))
        ) {
          throw new SdkError(
            "CHANGE_CONFLICT",
            `Editor document changed after review: ${operation.resource.path}`,
          );
        }
      }
      if (operation.kind === "create") {
        edit.createFile(uri, { ignoreIfExists: false, overwrite: false });
        edit.insert(uri, new vscode.Position(0, 0), operation.content);
      } else if (operation.kind === "delete") {
        edit.deleteFile(uri, { ignoreIfNotExists: false, recursive: false });
      } else {
        const document =
          openDocument ?? (await vscode.workspace.openTextDocument(uri));
        const end = document.lineAt(Math.max(0, document.lineCount - 1))
          .rangeIncludingLineBreak.end;
        edit.replace(
          uri,
          new vscode.Range(new vscode.Position(0, 0), end),
          operation.content,
        );
      }
    }
    const accepted = await vscode.workspace.applyEdit(edit, {
      isRefactoring: true,
    });
    if (!accepted) return false;
    await saveAppliedFiles(proposal.operations, async (path) => {
      const uri = vscode.Uri.joinPath(this.folder.uri, path);
      const document =
        vscode.workspace.textDocuments.find(
          (candidate) => candidate.uri.toString() === uri.toString(),
        ) ?? (await vscode.workspace.openTextDocument(uri));
      return document.save();
    });
    return true;
  }

  async openDiff(input: {
    path: string;
    title: string;
    before: string;
    after: string;
  }): Promise<void> {
    const id = `${Date.now()}-${this.#reviewSequence++}`;
    const before = vscode.Uri.from({
      scheme: "ai-code-assistant-review",
      authority: "before",
      path: `/${input.path}`,
      query: id,
    });
    const after = vscode.Uri.from({
      scheme: "ai-code-assistant-review",
      authority: "after",
      path: `/${input.path}`,
      query: id,
    });
    this.#reviewContent.set(before.toString(), input.before);
    this.#reviewContent.set(after.toString(), input.after);
    await vscode.commands.executeCommand(
      "vscode.diff",
      before,
      after,
      input.title,
      {
        preview: true,
        preserveFocus: false,
      },
    );
  }

  dispose(): void {
    this.#registration.dispose();
    this.#reviewEmitter.dispose();
    this.#reviewContent.clear();
  }

  #snapshot(document: vscode.TextDocument): EditorBufferSnapshot | undefined {
    const path = relativeDocumentPath(this.folder, document.uri);
    if (!path) return undefined;
    const previous = this.#timestamps.get(path);
    const timestamp =
      previous?.version === document.version
        ? previous.timestamp
        : new Date().toISOString();
    this.#timestamps.set(path, { version: document.version, timestamp });
    return {
      path,
      text: document.getText(),
      documentVersion: document.version,
      modifiedAt: timestamp,
      dirty: document.isDirty,
    };
  }
}
