import type { SecretStorage, TextEditor, Uri, WorkspaceFolder } from "vscode";

export const GEMINI_SECRET_KEY = "aiCodeAssistant.geminiApiKey" as const;

export interface WorkspaceSelectionHost {
  readonly folders: readonly WorkspaceFolder[] | undefined;
  readonly activeEditor: TextEditor | undefined;
  folderFor(uri: Uri): WorkspaceFolder | undefined;
  choose(
    items: readonly {
      label: string;
      description: string;
      folder: WorkspaceFolder;
    }[],
  ): Thenable<{ folder: WorkspaceFolder } | undefined>;
}

export async function selectWorkspaceFolder(
  host: WorkspaceSelectionHost,
): Promise<WorkspaceFolder | undefined> {
  const folders = host.folders ?? [];
  if (folders.length === 0) return undefined;
  const activeFolder = host.activeEditor
    ? host.folderFor(host.activeEditor.document.uri)
    : undefined;
  if (activeFolder) return activeFolder;
  if (folders.length === 1) return folders[0];
  return (
    await host.choose(
      folders.map((folder) => ({
        label: folder.name,
        description: folder.uri.fsPath,
        folder,
      })),
    )
  )?.folder;
}

export class CredentialVault {
  constructor(private readonly secrets: SecretStorage) {}

  getGeminiApiKey(): Thenable<string | undefined> {
    return this.secrets.get(GEMINI_SECRET_KEY);
  }

  async setGeminiApiKey(value: string): Promise<void> {
    const normalized = value.trim();
    if (normalized.length === 0) throw new Error("API key must not be empty.");
    await this.secrets.store(GEMINI_SECRET_KEY, normalized);
  }

  deleteGeminiApiKey(): Thenable<void> {
    return this.secrets.delete(GEMINI_SECRET_KEY);
  }
}
