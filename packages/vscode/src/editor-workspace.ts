import { createHash } from "node:crypto";
import {
  SdkError,
  type WorkspaceAdapter,
  type ChangeProposal,
  type WorkspaceApplyChangeRequest,
  type WorkspaceApplyChangeReceipt,
  type WorkspaceCapabilities,
  type WorkspaceFileVersion,
  type WorkspaceInspectChangeRequest,
  type WorkspaceInspectChangeResult,
  type WorkspaceListRequest,
  type WorkspaceListResult,
  type WorkspaceReadRequest,
  type WorkspaceReadResult,
  type WorkspaceSearchRequest,
  type WorkspaceSearchResult,
} from "@ai-code-assistant/core";

export interface EditorBufferSnapshot {
  readonly path: string;
  readonly text: string;
  readonly documentVersion: number;
  readonly modifiedAt: string;
  readonly dirty: boolean;
}

export interface EditorBufferHost {
  list(): readonly EditorBufferSnapshot[];
  get(path: string): EditorBufferSnapshot | undefined;
}

export interface EditorEditHost {
  apply(proposal: ChangeProposal): Promise<boolean>;
}

export function editorFileVersion(
  buffer: EditorBufferSnapshot,
): WorkspaceFileVersion {
  const bytes = Buffer.from(buffer.text, "utf8");
  return {
    schemaVersion: 1,
    algorithm: "sha256",
    value: `vscode:${buffer.documentVersion}:${createHash("sha256").update(bytes).digest("hex")}`,
    byteLength: bytes.byteLength,
    modifiedAt: buffer.modifiedAt,
  };
}

function requireWorkspace(workspaceId: string, actual: string): void {
  if (workspaceId !== actual) {
    throw new SdkError(
      "INVALID_INPUT",
      "Resource belongs to another workspace.",
    );
  }
}

export class EditorWorkspaceAdapter implements WorkspaceAdapter {
  readonly kind = "vscode-editor-workspace";
  #disposed = false;

  constructor(
    readonly workspaceId: string,
    private readonly delegate: WorkspaceAdapter,
    private readonly buffers: EditorBufferHost,
    private readonly edits?: EditorEditHost,
  ) {}

  async capabilities(workspaceId: string): Promise<WorkspaceCapabilities> {
    this.#requireActive();
    requireWorkspace(workspaceId, this.workspaceId);
    const capabilities = await this.delegate.capabilities(workspaceId);
    return { ...capabilities, write: this.edits !== undefined };
  }

  async list(request: WorkspaceListRequest = {}): Promise<WorkspaceListResult> {
    this.#requireActive();
    const disk = this.delegate.list
      ? await this.delegate.list(request)
      : { schemaVersion: 1 as const, entries: [], truncated: false };
    const entries = [...disk.entries];
    const present = new Set(entries.map((entry) => entry.resource.path));
    for (const buffer of this.buffers.list()) {
      if (present.has(buffer.path)) continue;
      if (
        request.path &&
        !buffer.path.startsWith(`${request.path.replace(/\/$/, "")}/`)
      )
        continue;
      entries.push({
        resource: {
          schemaVersion: 1,
          workspaceId: this.workspaceId,
          path: buffer.path,
        },
        kind: "file",
        byteLength: Buffer.byteLength(buffer.text),
        eligible: true,
      });
    }
    const maximum = request.maxEntries ?? entries.length;
    return {
      schemaVersion: 1,
      entries: entries.slice(0, maximum),
      truncated: disk.truncated || entries.length > maximum,
    };
  }

  async search(
    request: WorkspaceSearchRequest,
  ): Promise<WorkspaceSearchResult> {
    this.#requireActive();
    const disk = this.delegate.search
      ? await this.delegate.search(request)
      : {
          schemaVersion: 1 as const,
          matches: [],
          skipped: [],
          truncated: false,
        };
    const openPaths = new Set(this.buffers.list().map((buffer) => buffer.path));
    const matches = disk.matches.filter(
      (match) => !openPaths.has(match.resource.path),
    );
    const needle = request.caseSensitive
      ? request.query
      : request.query.toLowerCase();
    for (const buffer of this.buffers.list()) {
      if (request.path && !buffer.path.startsWith(request.path)) continue;
      for (const [index, line] of buffer.text.split("\n").entries()) {
        const haystack = request.caseSensitive ? line : line.toLowerCase();
        const column = haystack.indexOf(needle);
        if (column >= 0) {
          matches.push({
            resource: {
              schemaVersion: 1,
              workspaceId: this.workspaceId,
              path: buffer.path,
            },
            line: index + 1,
            column: column + 1,
            preview: line,
          });
        }
      }
    }
    const maximum = request.maxResults ?? 100;
    return {
      schemaVersion: 1,
      matches: matches.slice(0, maximum),
      skipped: disk.skipped,
      truncated: disk.truncated || matches.length > maximum,
    };
  }

  async read(request: WorkspaceReadRequest): Promise<WorkspaceReadResult> {
    this.#requireActive();
    requireWorkspace(request.resource.workspaceId, this.workspaceId);
    const buffer = this.buffers.get(request.resource.path);
    if (!buffer) {
      if (!this.delegate.read)
        throw new SdkError("UNSUPPORTED_CAPABILITY", "Read is unavailable.");
      return this.delegate.read(request);
    }
    const lines = buffer.text.split("\n");
    const totalLines = lines.length;
    const startLine = request.startLine ?? 1;
    const requestedEndLine = request.endLine ?? totalLines;
    if (
      startLine < 1 ||
      startLine > totalLines ||
      requestedEndLine < startLine
    ) {
      throw new SdkError(
        "INVALID_INPUT",
        "Requested editor line range is invalid.",
      );
    }
    const endLine = Math.min(requestedEndLine, totalLines);
    return {
      schemaVersion: 1,
      resource: request.resource,
      version: editorFileVersion(buffer),
      startLine,
      endLine,
      totalLines,
      lines: lines.slice(startLine - 1, endLine),
    };
  }

  async inspectChange(
    request: WorkspaceInspectChangeRequest,
  ): Promise<WorkspaceInspectChangeResult> {
    this.#requireActive();
    requireWorkspace(request.resource.workspaceId, this.workspaceId);
    const buffer = this.buffers.get(request.resource.path);
    if (buffer) {
      return {
        schemaVersion: 1,
        resource: request.resource,
        exists: true,
        version: editorFileVersion(buffer),
        content: buffer.text,
      };
    }
    if (!this.delegate.inspectChange) {
      throw new SdkError(
        "UNSUPPORTED_CAPABILITY",
        "Change inspection is unavailable.",
      );
    }
    return this.delegate.inspectChange(request);
  }

  async applyChange(
    request: WorkspaceApplyChangeRequest,
  ): Promise<WorkspaceApplyChangeReceipt> {
    this.#requireActive();
    if (!this.edits) {
      throw new SdkError(
        "UNSUPPORTED_CAPABILITY",
        "Editor writes are unavailable.",
      );
    }
    for (const operation of request.proposal.operations) {
      const inspected = await this.inspectChange({
        resource: operation.resource,
      });
      if (operation.kind === "create") {
        if (inspected.exists) {
          throw new SdkError(
            "CHANGE_CONFLICT",
            `Cannot create existing file: ${operation.resource.path}`,
          );
        }
      } else if (
        !inspected.exists ||
        inspected.version?.value !== operation.baseVersion.value
      ) {
        throw new SdkError(
          "CHANGE_CONFLICT",
          `Editor content changed after review: ${operation.resource.path}`,
          {
            details: { path: operation.resource.path },
            userAction: "Review a new proposal.",
          },
        );
      }
    }
    const accepted = await this.edits.apply(request.proposal);
    const receipts = [];
    for (const operation of request.proposal.operations) {
      const inspected = await this.inspectChange({
        resource: operation.resource,
      });
      const matches =
        operation.kind === "delete"
          ? !inspected.exists
          : inspected.exists && inspected.content === operation.content;
      if (!matches) continue;
      receipts.push({
        schemaVersion: 1 as const,
        kind: operation.kind,
        resource: operation.resource,
        status: "applied" as const,
        ...(operation.kind === "create"
          ? {}
          : { beforeVersion: operation.baseVersion }),
        ...(inspected.version === undefined
          ? {}
          : { afterVersion: inspected.version }),
      });
    }
    if (receipts.length === 0 && !accepted) {
      throw new SdkError(
        "CHANGE_CONFLICT",
        "VS Code rejected the reviewed workspace edit.",
        { userAction: "Review current buffers and request a new proposal." },
      );
    }
    return {
      schemaVersion: 1,
      proposalId: request.proposal.id,
      digest: request.proposal.digest,
      status:
        receipts.length === request.proposal.operations.length
          ? "applied"
          : "partial",
      operations: receipts,
    };
  }

  async gitState() {
    this.#requireActive();
    if (!this.delegate.gitState) {
      throw new SdkError("UNSUPPORTED_CAPABILITY", "Git state is unavailable.");
    }
    return this.delegate.gitState();
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    await this.delegate.dispose?.();
  }

  #requireActive(): void {
    if (this.#disposed)
      throw new SdkError("ADAPTER_FAILURE", "Editor workspace is disposed.");
  }
}
