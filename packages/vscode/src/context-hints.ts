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
  readonly activeDocumentPath?: string;
  readonly referencedPaths?: readonly string[];
}

export const EDITOR_HOST_HINT_LIMIT = 8;
export const EDITOR_HOST_HINT_MAX_LINES = 16;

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
  const seenRanges = new Set<string>();
  const add = (hint: HostContextHint): void => {
    if (hints.length >= EDITOR_HOST_HINT_LIMIT) return;
    const start = hint.startLine ?? 1;
    const end = hint.endLine ?? start + EDITOR_HOST_HINT_MAX_LINES - 1;
    const key = `${hint.resource.path}:${start}-${end}`;
    if (seenRanges.has(key)) return;
    seenRanges.add(key);
    hints.push(hint);
  };
  const boundedRange = (startLine: number, endLine: number) => ({
    startLine,
    endLine: Math.min(
      Math.max(startLine, endLine),
      startLine + EDITOR_HOST_HINT_MAX_LINES - 1,
    ),
  });

  // Explicit file mentions carry the strongest intent, followed by selections
  // and the active document. Repository search fills the remaining SDK slots.
  for (const path of context.referencedPaths ?? []) {
    const document = documents.get(path);
    add({
      resource: resource(workspaceId, path),
      origin: "host",
      ...(document === undefined ? {} : { snapshot: snapshot(document) }),
    });
  }
  for (const selection of context.selections) {
    const document = documents.get(selection.path);
    add({
      resource: resource(workspaceId, selection.path),
      origin: "selection",
      ...boundedRange(selection.startLine, selection.endLine),
      ...(document === undefined ? {} : { snapshot: snapshot(document) }),
    });
  }
  const activeDocument = context.activeDocumentPath
    ? documents.get(context.activeDocumentPath)
    : undefined;
  if (activeDocument) {
    add({
      resource: resource(workspaceId, activeDocument.path),
      origin: "open-document",
      snapshot: snapshot(activeDocument),
    });
  }
  for (const diagnostic of context.diagnostics) {
    const document = documents.get(diagnostic.path);
    add({
      resource: resource(workspaceId, diagnostic.path),
      origin: "diagnostic",
      ...boundedRange(diagnostic.startLine, diagnostic.endLine),
      ...(document === undefined ? {} : { snapshot: snapshot(document) }),
    });
  }
  for (const document of context.documents) {
    add({
      resource: resource(workspaceId, document.path),
      origin: "open-document",
      snapshot: snapshot(document),
    });
  }
  return Object.freeze(hints);
}
