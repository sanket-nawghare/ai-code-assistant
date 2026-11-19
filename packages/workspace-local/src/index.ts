import { createHash } from "node:crypto";
import type { Dirent } from "node:fs";
import { access, readFile, readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep, win32 } from "node:path";

import {
  SdkError,
  type WorkspaceAdapter,
  type WorkspaceCapabilities,
  type WorkspaceFileEntry,
  type WorkspaceFileVersion,
  type WorkspaceListRequest,
  type WorkspaceListResult,
  type WorkspaceReadRequest,
  type WorkspaceReadResult,
  type WorkspaceResourceReference,
  type WorkspaceSearchMatch,
  type WorkspaceSearchRequest,
  type WorkspaceSearchResult,
  type WorkspaceSkippedResource,
  type WorkspaceSkipReason,
} from "@ai-code-assistant/core";

export interface LocalWorkspaceOptions {
  root: string;
  workspaceId?: string;
  maxFileBytes?: number;
  maxEntries?: number;
  maxSearchResults?: number;
  maxReadLines?: number;
}

const DEFAULT_MAX_FILE_BYTES = 1_048_576;
const DEFAULT_MAX_ENTRIES = 10_000;
const DEFAULT_MAX_SEARCH_RESULTS = 100;
const DEFAULT_MAX_READ_LINES = 1_000;

function boundedInteger(
  value: number | undefined,
  fallback: number,
  maximum: number,
  field: string,
): number {
  const candidate = value ?? fallback;
  if (
    !Number.isSafeInteger(candidate) ||
    candidate < 1 ||
    candidate > maximum
  ) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      `${field} must be an integer from 1 through ${maximum}.`,
    );
  }
  return candidate;
}

function filesystemError(error: unknown, path: string): SdkError {
  if (typeof error === "object" && error !== null && "code" in error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") {
      return new SdkError(
        "WORKSPACE_NOT_FOUND",
        "Workspace resource was not found.",
        {
          details: { path },
        },
      );
    }
    if (error.code === "EACCES" || error.code === "EPERM") {
      return new SdkError(
        "WORKSPACE_ACCESS_DENIED",
        "Workspace resource is not readable.",
        { details: { path } },
      );
    }
  }
  return error instanceof SdkError
    ? error
    : new SdkError("ADAPTER_FAILURE", "Local workspace operation failed.");
}

function requireWorkspaceId(value: string): string {
  const workspaceId = value.trim();
  if (workspaceId.length === 0 || workspaceId.length > 256) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      "workspaceId must contain 1 through 256 characters.",
    );
  }
  return workspaceId;
}

export function normalizeWorkspacePath(value: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.includes("\0") ||
    value.includes("\\") ||
    isAbsolute(value) ||
    win32.isAbsolute(value)
  ) {
    throw new SdkError(
      "WORKSPACE_OUTSIDE_ROOT",
      "Workspace paths must be non-empty POSIX-style relative paths.",
    );
  }
  const segments = value.split("/");
  if (
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    )
  ) {
    throw new SdkError(
      "WORKSPACE_OUTSIDE_ROOT",
      "Workspace paths must not contain empty, current, or parent segments.",
      { details: { path: value } },
    );
  }
  return segments.join("/");
}

function isContained(root: string, candidate: string): boolean {
  const difference = relative(root, candidate);
  return (
    difference === "" ||
    (!difference.startsWith(`..${sep}`) && difference !== "..")
  );
}

export class LocalWorkspaceAdapter implements WorkspaceAdapter {
  readonly kind = "local-workspace";
  readonly workspaceId: string;
  readonly #root: string;
  readonly #maxFileBytes: number;
  readonly #maxEntries: number;
  readonly #maxSearchResults: number;
  readonly #maxReadLines: number;

  private constructor(
    root: string,
    workspaceId: string,
    limits: {
      maxFileBytes: number;
      maxEntries: number;
      maxSearchResults: number;
      maxReadLines: number;
    },
  ) {
    this.#root = root;
    this.workspaceId = workspaceId;
    this.#maxFileBytes = limits.maxFileBytes;
    this.#maxEntries = limits.maxEntries;
    this.#maxSearchResults = limits.maxSearchResults;
    this.#maxReadLines = limits.maxReadLines;
  }

  static async open(
    options: LocalWorkspaceOptions,
  ): Promise<LocalWorkspaceAdapter> {
    if (
      typeof options !== "object" ||
      options === null ||
      !options.root?.trim()
    ) {
      throw new SdkError(
        "INVALID_CONFIGURATION",
        "A local workspace root is required.",
      );
    }
    let canonicalRoot: string;
    try {
      canonicalRoot = await realpath(options.root);
      const rootStat = await stat(canonicalRoot);
      if (!rootStat.isDirectory()) {
        throw new SdkError(
          "INVALID_CONFIGURATION",
          "Local workspace root must be a directory.",
        );
      }
      await access(canonicalRoot);
    } catch (error) {
      throw filesystemError(error, ".");
    }
    const generatedId = `local:${createHash("sha256")
      .update(canonicalRoot)
      .digest("hex")
      .slice(0, 16)}`;
    return new LocalWorkspaceAdapter(
      canonicalRoot,
      requireWorkspaceId(options.workspaceId ?? generatedId),
      {
        maxFileBytes: boundedInteger(
          options.maxFileBytes,
          DEFAULT_MAX_FILE_BYTES,
          DEFAULT_MAX_FILE_BYTES,
          "maxFileBytes",
        ),
        maxEntries: boundedInteger(
          options.maxEntries,
          DEFAULT_MAX_ENTRIES,
          DEFAULT_MAX_ENTRIES,
          "maxEntries",
        ),
        maxSearchResults: boundedInteger(
          options.maxSearchResults,
          DEFAULT_MAX_SEARCH_RESULTS,
          1_000,
          "maxSearchResults",
        ),
        maxReadLines: boundedInteger(
          options.maxReadLines,
          DEFAULT_MAX_READ_LINES,
          10_000,
          "maxReadLines",
        ),
      },
    );
  }

  async capabilities(workspaceId: string): Promise<WorkspaceCapabilities> {
    this.#requireBinding(workspaceId);
    return {
      contractVersion: 1,
      read: true,
      write: false,
      list: true,
      search: true,
      versions: true,
      gitStatus: false,
    };
  }

  async list(request: WorkspaceListRequest = {}): Promise<WorkspaceListResult> {
    const maxEntries = boundedInteger(
      request.maxEntries,
      this.#maxEntries,
      this.#maxEntries,
      "maxEntries",
    );
    const startPath =
      request.path === undefined
        ? undefined
        : normalizeWorkspacePath(request.path);
    const startDirectory = await this.#canonicalDirectory(startPath);
    const entries: WorkspaceFileEntry[] = [];
    let truncated = false;

    const walk = async (
      directory: string,
      relativeDirectory: string,
    ): Promise<void> => {
      let children: Dirent[];
      try {
        children = await readdir(directory, { withFileTypes: true });
      } catch (error) {
        throw filesystemError(error, relativeDirectory || ".");
      }
      children.sort((left, right) => left.name.localeCompare(right.name, "en"));
      for (const child of children) {
        if (entries.length >= maxEntries) {
          truncated = true;
          return;
        }
        const path = relativeDirectory
          ? `${relativeDirectory}/${child.name}`
          : child.name;
        const resource = this.resource(path);
        if (child.isDirectory()) {
          entries.push({ resource, kind: "directory", eligible: false });
          await walk(resolve(directory, child.name), path);
          if (truncated) return;
        } else if (child.isSymbolicLink()) {
          entries.push({
            resource,
            kind: "symlink",
            eligible: false,
            skipReason: "symlink",
          });
        } else if (child.isFile()) {
          const classification = await this.#classifyFile(
            resolve(directory, child.name),
            resource,
          );
          entries.push(classification);
        } else {
          entries.push({
            resource,
            kind: "file",
            eligible: false,
            skipReason: "unsupported",
          });
        }
      }
    };

    await walk(startDirectory, startPath ?? "");
    return Object.freeze({
      schemaVersion: 1,
      entries: Object.freeze(entries),
      truncated,
    });
  }

  async search(
    request: WorkspaceSearchRequest,
  ): Promise<WorkspaceSearchResult> {
    if (
      typeof request !== "object" ||
      request === null ||
      !request.query?.length
    ) {
      throw new SdkError(
        "INVALID_INPUT",
        "A non-empty lexical search query is required.",
      );
    }
    if (request.query.length > 256 || request.query.includes("\n")) {
      throw new SdkError(
        "INVALID_INPUT",
        "Lexical search query must be one line of at most 256 characters.",
      );
    }
    const maxResults = boundedInteger(
      request.maxResults,
      this.#maxSearchResults,
      this.#maxSearchResults,
      "maxResults",
    );
    const listing = await this.list({
      ...(request.path === undefined ? {} : { path: request.path }),
      maxEntries: this.#maxEntries,
    });
    const matches: WorkspaceSearchMatch[] = [];
    const skipped: WorkspaceSkippedResource[] = [];
    const needle = request.caseSensitive
      ? request.query
      : request.query.toLocaleLowerCase("en");
    let truncated = listing.truncated;

    for (const entry of listing.entries) {
      if (entry.kind !== "file") continue;
      if (!entry.eligible) {
        if (entry.skipReason)
          skipped.push({ resource: entry.resource, reason: entry.skipReason });
        continue;
      }
      const result = await this.read({ resource: entry.resource });
      for (let index = 0; index < result.lines.length; index += 1) {
        const line = result.lines[index] ?? "";
        const haystack = request.caseSensitive
          ? line
          : line.toLocaleLowerCase("en");
        const column = haystack.indexOf(needle);
        if (column === -1) continue;
        if (matches.length >= maxResults) {
          truncated = true;
          break;
        }
        matches.push({
          resource: entry.resource,
          line: index + 1,
          column: column + 1,
          preview: line.slice(0, 500),
        });
      }
      if (matches.length >= maxResults) {
        truncated = true;
        break;
      }
    }

    return Object.freeze({
      schemaVersion: 1,
      matches: Object.freeze(matches),
      skipped: Object.freeze(skipped),
      truncated,
    });
  }

  async read(request: WorkspaceReadRequest): Promise<WorkspaceReadResult> {
    if (typeof request !== "object" || request === null || !request.resource) {
      throw new SdkError("INVALID_INPUT", "A workspace resource is required.");
    }
    const startLine = request.startLine ?? 1;
    const endLine = request.endLine ?? startLine + this.#maxReadLines - 1;
    if (
      !Number.isSafeInteger(startLine) ||
      !Number.isSafeInteger(endLine) ||
      startLine < 1 ||
      endLine < startLine ||
      endLine - startLine + 1 > this.#maxReadLines
    ) {
      throw new SdkError(
        "INVALID_INPUT",
        `Line range must be positive, ordered, and at most ${this.#maxReadLines} lines.`,
      );
    }
    const canonicalPath = await this.#canonicalFile(request.resource);
    const { content, version } = await this.#readEligibleFile(
      canonicalPath,
      request.resource,
    );
    const lines = content.split(/\r?\n/);
    if (lines.at(-1) === "") lines.pop();
    const selected = lines.slice(startLine - 1, endLine);
    const actualEnd =
      selected.length === 0 ? startLine - 1 : startLine + selected.length - 1;
    return Object.freeze({
      schemaVersion: 1,
      resource: request.resource,
      version,
      startLine,
      endLine: actualEnd,
      totalLines: lines.length,
      lines: Object.freeze(selected),
    });
  }

  resource(path: string): WorkspaceResourceReference {
    return Object.freeze({
      schemaVersion: 1,
      workspaceId: this.workspaceId,
      path: normalizeWorkspacePath(path),
    });
  }

  async version(
    resource: WorkspaceResourceReference,
  ): Promise<WorkspaceFileVersion> {
    const canonicalPath = await this.#canonicalFile(resource);
    try {
      const [content, fileStat] = await Promise.all([
        readFile(canonicalPath),
        stat(canonicalPath),
      ]);
      if (!fileStat.isFile()) {
        throw new SdkError(
          "WORKSPACE_UNSUPPORTED_FILE",
          "Workspace resource is not a regular file.",
          { details: { path: resource.path } },
        );
      }
      return Object.freeze({
        schemaVersion: 1,
        algorithm: "sha256",
        value: createHash("sha256").update(content).digest("hex"),
        byteLength: content.byteLength,
        modifiedAt: fileStat.mtime.toISOString(),
      });
    } catch (error) {
      throw filesystemError(error, resource.path);
    }
  }

  async #classifyFile(
    canonicalPath: string,
    resource: WorkspaceResourceReference,
  ): Promise<WorkspaceFileEntry> {
    try {
      const fileStat = await stat(canonicalPath);
      if (fileStat.size > this.#maxFileBytes) {
        return {
          resource,
          kind: "file",
          byteLength: fileStat.size,
          eligible: false,
          skipReason: "oversized",
        };
      }
      const content = await readFile(canonicalPath);
      const reason = this.#unsupportedReason(content);
      return {
        resource,
        kind: "file",
        byteLength: content.byteLength,
        eligible: reason === undefined,
        ...(reason === undefined ? {} : { skipReason: reason }),
      };
    } catch (error) {
      const mapped = filesystemError(error, resource.path);
      if (mapped.code === "WORKSPACE_ACCESS_DENIED") {
        return {
          resource,
          kind: "file",
          eligible: false,
          skipReason: "unreadable",
        };
      }
      throw mapped;
    }
  }

  async #readEligibleFile(
    canonicalPath: string,
    resource: WorkspaceResourceReference,
  ): Promise<{ content: string; version: WorkspaceFileVersion }> {
    try {
      const fileStat = await stat(canonicalPath);
      if (!fileStat.isFile()) {
        throw new SdkError(
          "WORKSPACE_UNSUPPORTED_FILE",
          "Workspace resource is not a regular file.",
          { details: { path: resource.path } },
        );
      }
      if (fileStat.size > this.#maxFileBytes) {
        throw new SdkError(
          "WORKSPACE_FILE_TOO_LARGE",
          "Workspace resource exceeds the configured file-size limit.",
          { details: { path: resource.path, byteLength: fileStat.size } },
        );
      }
      const buffer = await readFile(canonicalPath);
      const reason = this.#unsupportedReason(buffer);
      if (reason !== undefined) {
        throw new SdkError(
          "WORKSPACE_UNSUPPORTED_FILE",
          "Workspace resource is binary or is not valid UTF-8 text.",
          { details: { path: resource.path, reason } },
        );
      }
      return {
        content: new TextDecoder("utf-8", { fatal: true }).decode(buffer),
        version: Object.freeze({
          schemaVersion: 1,
          algorithm: "sha256",
          value: createHash("sha256").update(buffer).digest("hex"),
          byteLength: buffer.byteLength,
          modifiedAt: fileStat.mtime.toISOString(),
        }),
      };
    } catch (error) {
      throw filesystemError(error, resource.path);
    }
  }

  #unsupportedReason(content: Uint8Array): WorkspaceSkipReason | undefined {
    if (content.includes(0)) return "binary";
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(content);
      return undefined;
    } catch {
      return "unsupported";
    }
  }

  async #canonicalDirectory(path: string | undefined): Promise<string> {
    if (path === undefined) return this.#root;
    const resource = this.resource(path);
    const canonical = await this.#canonicalFile(resource);
    try {
      if (!(await stat(canonical)).isDirectory()) {
        throw new SdkError(
          "WORKSPACE_UNSUPPORTED_FILE",
          "Workspace listing path must be a directory.",
          { details: { path } },
        );
      }
      return canonical;
    } catch (error) {
      throw filesystemError(error, path);
    }
  }

  async #canonicalFile(resource: WorkspaceResourceReference): Promise<string> {
    this.#requireBinding(resource.workspaceId);
    const normalized = normalizeWorkspacePath(resource.path);
    const candidate = resolve(this.#root, ...normalized.split("/"));
    if (!isContained(this.#root, candidate)) {
      throw new SdkError(
        "WORKSPACE_OUTSIDE_ROOT",
        "Workspace resource resolves outside the bound root.",
        { details: { path: normalized } },
      );
    }
    try {
      const canonical = await realpath(candidate);
      if (!isContained(this.#root, canonical)) {
        throw new SdkError(
          "WORKSPACE_OUTSIDE_ROOT",
          "Workspace resource resolves outside the bound root.",
          { details: { path: normalized } },
        );
      }
      return canonical;
    } catch (error) {
      throw filesystemError(error, normalized);
    }
  }

  #requireBinding(workspaceId: string): void {
    if (workspaceId !== this.workspaceId) {
      throw new SdkError(
        "WORKSPACE_CONFLICT",
        "Workspace resource belongs to a different workspace.",
      );
    }
  }
}

export async function openLocalWorkspace(
  options: LocalWorkspaceOptions,
): Promise<LocalWorkspaceAdapter> {
  return LocalWorkspaceAdapter.open(options);
}
