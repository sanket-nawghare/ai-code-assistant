import type {
  HostContextHint,
  WorkspaceFileVersion,
} from "@ai-code-assistant/core";

export interface EditorDocumentSnapshot {
  readonly path: string;
  readonly text: string;
  readonly version: number;
  readonly baseVersion?: WorkspaceFileVersion;
}

export interface EditorSelectionSnapshot {
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
}

export interface EditorDiagnosticSnapshot {
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
}

export interface EditorContextSnapshot {
  readonly documents: readonly EditorDocumentSnapshot[];
  readonly selections: readonly EditorSelectionSnapshot[];
  readonly diagnostics: readonly EditorDiagnosticSnapshot[];
}

function resource(workspaceId: string, path: string) {
  return { schemaVersion: 1 as const, workspaceId, path };
}

function snapshot(document: EditorDocumentSnapshot) {
  return {
    text: document.text,
    version: `vscode-document:${document.version}`,
    ...(document.baseVersion === undefined
      ? {}
      : { baseVersion: document.baseVersion }),
  };
}

export function buildEditorContextHints(
  workspaceId: string,
  context: EditorContextSnapshot,
): readonly HostContextHint[] {
  const documents = new Map(
    context.documents.map((document) => [document.path, document]),
  );
  const hints: HostContextHint[] = [];
  for (const document of context.documents) {
    hints.push({
      resource: resource(workspaceId, document.path),
      origin: "open-document",
      snapshot: snapshot(document),
    });
  }
  for (const selection of context.selections) {
    const document = documents.get(selection.path);
    hints.push({
      resource: resource(workspaceId, selection.path),
      origin: "selection",
      startLine: selection.startLine,
      endLine: selection.endLine,
      ...(document === undefined ? {} : { snapshot: snapshot(document) }),
    });
  }
  for (const diagnostic of context.diagnostics) {
    const document = documents.get(diagnostic.path);
    hints.push({
      resource: resource(workspaceId, diagnostic.path),
      origin: "diagnostic",
      startLine: diagnostic.startLine,
      endLine: diagnostic.endLine,
      ...(document === undefined ? {} : { snapshot: snapshot(document) }),
    });
  }
  return Object.freeze(hints);
}
