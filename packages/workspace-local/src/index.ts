import { createHash } from "node:crypto";
import { access, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep, win32 } from "node:path";

import {
  SdkError,
  type WorkspaceAdapter,
  type WorkspaceCapabilities,
  type WorkspaceFileVersion,
  type WorkspaceResourceReference,
} from "@ai-code-assistant/core";

export interface LocalWorkspaceOptions {
  root: string;
  workspaceId?: string;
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

  private constructor(root: string, workspaceId: string) {
    this.#root = root;
    this.workspaceId = workspaceId;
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
    );
  }

  async capabilities(workspaceId: string): Promise<WorkspaceCapabilities> {
    this.#requireBinding(workspaceId);
    return {
      contractVersion: 1,
      read: true,
      write: false,
      list: false,
      search: false,
      versions: true,
      gitStatus: false,
    };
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
