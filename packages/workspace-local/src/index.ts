import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import type { Dirent } from "node:fs";
import {
  access,
  chmod,
  link,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import {
  dirname,
  isAbsolute,
  matchesGlob,
  relative,
  resolve,
  sep,
  win32,
} from "node:path";

import {
  SdkError,
  type WorkspaceAdapter,
  type WorkspaceApplyChangeReceipt,
  type WorkspaceApplyChangeRequest,
  type ChangeRecoveryReference,
  type WorkspaceCapabilities,
  type WorkspaceFileEntry,
  type WorkspaceFileVersion,
  type WorkspaceGitEntry,
  type WorkspaceGitFileState,
  type WorkspaceGitState,
  type WorkspaceListRequest,
  type WorkspaceListResult,
  type WorkspaceInspectChangeRequest,
  type WorkspaceInspectChangeResult,
  type WorkspaceReadRequest,
  type WorkspaceReadResult,
  type WorkspaceReconcileChangesResult,
  type WorkspaceRecoverChangeReceipt,
  type WorkspaceRecoverChangeRequest,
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
  exclude?: readonly string[];
}

interface IgnoreRule {
  base: string;
  pattern: string;
  negated: boolean;
  directoryOnly: boolean;
}

interface ProcessResult {
  code: number;
  stdout: string;
  stderr: string;
}

interface ChangeJournalOperation {
  kind: "create" | "update" | "delete";
  path: string;
  beforeContent?: string;
  afterContent?: string;
  beforeVersion?: WorkspaceFileVersion;
  afterVersion?: WorkspaceFileVersion;
}

interface ChangeJournal {
  schemaVersion: 1;
  proposalId: string;
  digest: string;
  workspaceId: string;
  status: "applying" | "applied" | "partial" | "recovered";
  completed: number;
  operations: ChangeJournalOperation[];
}

const DEFAULT_MAX_FILE_BYTES = 1_048_576;
const DEFAULT_MAX_ENTRIES = 10_000;
const DEFAULT_MAX_SEARCH_RESULTS = 100;
const DEFAULT_MAX_READ_LINES = 1_000;
const HARD_EXCLUSIONS = Object.freeze([
  ".git",
  ".git/**",
  ".ai-code-assistant",
  ".ai-code-assistant/**",
  "node_modules",
  "node_modules/**",
  "**/node_modules",
  "**/node_modules/**",
  "dist",
  "dist/**",
  "**/dist",
  "**/dist/**",
  "build",
  "build/**",
  "**/build",
  "**/build/**",
  "coverage",
  "coverage/**",
  "**/coverage",
  "**/coverage/**",
  ".next",
  ".next/**",
  "**/.next",
  "**/.next/**",
  ".turbo",
  ".turbo/**",
  "**/.turbo",
  "**/.turbo/**",
  ".env",
  ".env.*",
  "**/.env",
  "**/.env.*",
  "*.pem",
  "**/*.pem",
  "*.key",
  "**/*.key",
  "*.p12",
  "**/*.p12",
  "*.pfx",
  "**/*.pfx",
  ".npmrc",
  "**/.npmrc",
  ".yarnrc",
  "**/.yarnrc",
  ".yarnrc.yml",
  "**/.yarnrc.yml",
  ".netrc",
  "**/.netrc",
]);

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

function exclusionPatterns(
  values: readonly string[] | undefined,
): readonly string[] {
  if (values === undefined) return Object.freeze([]);
  const normalized = values.map((value) => {
    const pattern = value.trim().replaceAll("\\", "/");
    if (
      pattern.length === 0 ||
      pattern.includes("\0") ||
      pattern.startsWith("!") ||
      pattern.startsWith("/") ||
      pattern.split("/").includes("..")
    ) {
      throw new SdkError(
        "INVALID_CONFIGURATION",
        "Workspace exclusion patterns must be relative, non-negated glob patterns.",
      );
    }
    return pattern;
  });
  return Object.freeze(normalized);
}

function pathMatchesPattern(path: string, pattern: string): boolean {
  const directoryPattern = pattern.endsWith("/")
    ? pattern.slice(0, -1)
    : pattern;
  if (matchesGlob(path, directoryPattern) || matchesGlob(path, pattern))
    return true;
  const segments = path.split("/");
  return segments
    .slice(0, -1)
    .some((_, index) =>
      matchesGlob(segments.slice(0, index + 1).join("/"), directoryPattern),
    );
}

function runGit(root: string, args: readonly string[]): Promise<ProcessResult> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      "git",
      ["-c", "core.quotepath=false", ...args],
      {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 1_048_576,
        timeout: 5_000,
        killSignal: "SIGKILL",
        windowsHide: true,
        env: {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          LC_ALL: "C",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_OPTIONAL_LOCKS: "0",
          GIT_TERMINAL_PROMPT: "0",
        },
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolvePromise({ code: 0, stdout, stderr });
          return;
        }
        if (typeof error.code === "number") {
          resolvePromise({ code: error.code, stdout, stderr });
          return;
        }
        if (error.code === "ENOENT") {
          resolvePromise({ code: 127, stdout: "", stderr: "" });
          return;
        }
        rejectPromise(
          new SdkError("ADAPTER_FAILURE", "Bounded Git status probe failed."),
        );
      },
    );
  });
}

function gitFileState(
  indexState: string,
  worktreeState: string,
): WorkspaceGitFileState {
  if (indexState === "?" && worktreeState === "?") return "untracked";
  if (
    indexState === "U" ||
    worktreeState === "U" ||
    `${indexState}${worktreeState}` === "AA" ||
    `${indexState}${worktreeState}` === "DD"
  ) {
    return "conflicted";
  }
  if (indexState === "R" || worktreeState === "R") return "renamed";
  if (indexState === "C" || worktreeState === "C") return "copied";
  if (indexState === "D" || worktreeState === "D") return "deleted";
  if (indexState === "A" || worktreeState === "A") return "added";
  return "modified";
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
  readonly #exclusions: readonly string[];
  readonly #ignoreRules = new Map<string, readonly IgnoreRule[]>();
  #writeActive = false;

  private constructor(
    root: string,
    workspaceId: string,
    limits: {
      maxFileBytes: number;
      maxEntries: number;
      maxSearchResults: number;
      maxReadLines: number;
      exclusions: readonly string[];
    },
  ) {
    this.#root = root;
    this.workspaceId = workspaceId;
    this.#maxFileBytes = limits.maxFileBytes;
    this.#maxEntries = limits.maxEntries;
    this.#maxSearchResults = limits.maxSearchResults;
    this.#maxReadLines = limits.maxReadLines;
    this.#exclusions = limits.exclusions;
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
        exclusions: exclusionPatterns(options.exclude),
      },
    );
  }

  async capabilities(workspaceId: string): Promise<WorkspaceCapabilities> {
    this.#requireBinding(workspaceId);
    return {
      contractVersion: 1,
      read: true,
      write: true,
      list: true,
      search: true,
      versions: true,
      gitStatus: true,
    };
  }

  async inspectChange(
    request: WorkspaceInspectChangeRequest,
  ): Promise<WorkspaceInspectChangeResult> {
    if (!request?.resource)
      throw new SdkError("INVALID_INPUT", "A change resource is required.");
    this.#requireBinding(request.resource.workspaceId);
    const path = normalizeWorkspacePath(request.resource.path);
    const reason = await this.#policyReason(path, false);
    if (reason !== undefined)
      throw new SdkError(
        "WORKSPACE_EXCLUDED",
        "Change resource is excluded by policy.",
        {
          details: { path, reason },
        },
      );
    const candidate = resolve(this.#root, ...path.split("/"));
    if (!isContained(this.#root, candidate))
      throw new SdkError(
        "WORKSPACE_OUTSIDE_ROOT",
        "Change resource is outside the workspace.",
      );
    try {
      const canonical = await realpath(candidate);
      if (!isContained(this.#root, canonical))
        throw new SdkError(
          "WORKSPACE_OUTSIDE_ROOT",
          "Change resource is outside the workspace.",
        );
      const { content, version } = await this.#readEligibleFile(
        canonical,
        request.resource,
      );
      return Object.freeze({
        schemaVersion: 1,
        resource: this.resource(path),
        exists: true,
        version,
        content,
      });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        const parent = await realpath(dirname(candidate));
        if (!isContained(this.#root, parent))
          throw new SdkError(
            "WORKSPACE_OUTSIDE_ROOT",
            "Change parent is outside the workspace.",
          );
        return Object.freeze({
          schemaVersion: 1,
          resource: this.resource(path),
          exists: false,
        });
      }
      throw filesystemError(error, path);
    }
  }

  async applyChange(
    request: WorkspaceApplyChangeRequest,
  ): Promise<WorkspaceApplyChangeReceipt> {
    const proposal = request?.proposal;
    if (!proposal || proposal.workspaceId !== this.workspaceId)
      throw new SdkError(
        "WORKSPACE_CONFLICT",
        "Change proposal is not bound to this workspace.",
      );
    if (this.#writeActive)
      throw new SdkError(
        "WORKSPACE_CONFLICT",
        "Another workspace change is already being applied.",
        { userAction: "Wait for the active change to finish and retry." },
      );
    this.#writeActive = true;
    try {
      const stateDirectory = resolve(
        this.#root,
        ".ai-code-assistant",
        "change-journal",
      );
      const journalPath = resolve(stateDirectory, `${proposal.digest}.json`);
      const previous = await this.#readJournal(journalPath);
      if (previous?.status === "applied")
        throw new SdkError(
          "CHANGE_ALREADY_APPLIED",
          "This reviewed change was already applied.",
          {
            details: {
              proposalId: previous.proposalId,
              digest: previous.digest,
            },
          },
        );
      if (previous !== undefined)
        throw new SdkError(
          "CHANGE_PARTIAL_FAILURE",
          "An interrupted application of this change requires reconciliation.",
          {
            details: {
              proposalId: previous.proposalId,
              digest: previous.digest,
              completedOperations: previous.completed,
            },
            userAction:
              "Inspect and recover the recorded change before retrying.",
          },
        );
      const inspected: WorkspaceInspectChangeResult[] = [];
      for (const operation of proposal.operations) {
        const current = await this.inspectChange({
          resource: operation.resource,
        });
        if (operation.kind === "create") {
          if (current.exists)
            throw new SdkError("CHANGE_CONFLICT", "Create target now exists.", {
              details: { path: operation.resource.path },
            });
        } else if (
          !current.exists ||
          current.version?.value !== operation.baseVersion.value
        ) {
          throw new SdkError(
            "CHANGE_CONFLICT",
            "Change base is stale or missing.",
            {
              details: {
                path: operation.resource.path,
                expectedVersion: operation.baseVersion.value,
                actualVersion: current.version?.value ?? "missing",
              },
              userAction: "Review a new proposal against current content.",
            },
          );
        }
        inspected.push(current);
      }

      await mkdir(stateDirectory, { recursive: true, mode: 0o700 });
      await chmod(resolve(this.#root, ".ai-code-assistant"), 0o700);
      await chmod(stateDirectory, 0o700);
      const staged = [];
      for (const [index, operation] of proposal.operations.entries()) {
        if (operation.kind === "delete") {
          staged.push(undefined);
          continue;
        }
        const stagePath = resolve(
          stateDirectory,
          `${proposal.digest}-${index}-${randomUUID()}.stage`,
        );
        const target = resolve(
          this.#root,
          ...operation.resource.path.split("/"),
        );
        const mode =
          operation.kind === "create"
            ? 0o600
            : (await stat(target)).mode & 0o777;
        await writeFile(stagePath, operation.content, {
          encoding: "utf8",
          flag: "wx",
          mode,
        });
        staged.push(stagePath);
      }
      const journal: ChangeJournal = {
        schemaVersion: 1,
        proposalId: proposal.id,
        digest: proposal.digest,
        workspaceId: proposal.workspaceId,
        status: "applying",
        completed: 0,
        operations: proposal.operations.map((operation, index) => ({
          kind: operation.kind,
          path: operation.resource.path,
          ...(inspected[index]?.content === undefined
            ? {}
            : { beforeContent: inspected[index].content }),
          ...(inspected[index]?.version === undefined
            ? {}
            : { beforeVersion: inspected[index].version }),
          ...(operation.kind === "delete"
            ? {}
            : { afterContent: operation.content }),
        })),
      };
      await this.#writeJournal(journalPath, journal);

      const receipts = [];
      try {
        for (const [index, operation] of proposal.operations.entries()) {
          const current = await this.inspectChange({
            resource: operation.resource,
          });
          const candidate = resolve(
            this.#root,
            ...operation.resource.path.split("/"),
          );
          if (operation.kind === "create") {
            if (current.exists)
              throw new SdkError(
                "CHANGE_CONFLICT",
                "Create target changed after preflight.",
                { details: { path: operation.resource.path } },
              );
            const stagePath = staged[index];
            if (!stagePath)
              throw new SdkError(
                "INTERNAL_ERROR",
                "Staged content is missing.",
              );
            await link(stagePath, candidate);
            await unlink(stagePath);
          } else {
            if (current.version?.value !== operation.baseVersion.value)
              throw new SdkError(
                "CHANGE_CONFLICT",
                "Change target changed after preflight.",
                { details: { path: operation.resource.path } },
              );
            if (operation.kind === "delete") await unlink(candidate);
            else {
              const stagePath = staged[index];
              if (!stagePath)
                throw new SdkError(
                  "INTERNAL_ERROR",
                  "Staged content is missing.",
                );
              await rename(stagePath, candidate);
            }
          }
          const after =
            operation.kind === "delete"
              ? undefined
              : await this.inspectChange({ resource: operation.resource });
          const journalOperation = journal.operations[index];
          if (!journalOperation)
            throw new SdkError(
              "INTERNAL_ERROR",
              "Journal operation is missing.",
            );
          if (after?.version !== undefined)
            journalOperation.afterVersion = after.version;
          journal.completed = index + 1;
          receipts.push({
            schemaVersion: 1 as const,
            kind: operation.kind,
            resource: operation.resource,
            status: "applied" as const,
            ...(inspected[index]?.version === undefined
              ? {}
              : { beforeVersion: inspected[index].version }),
            ...(after?.version === undefined
              ? {}
              : { afterVersion: after.version }),
          });
          await this.#writeJournal(journalPath, journal);
        }
      } catch (error) {
        journal.status = receipts.length === 0 ? "applying" : "partial";
        await this.#writeJournal(journalPath, journal);
        for (const stagePath of staged) {
          if (stagePath) await unlink(stagePath).catch(() => undefined);
        }
        if (receipts.length === 0) throw error;
        return Object.freeze({
          schemaVersion: 1,
          proposalId: proposal.id,
          digest: proposal.digest,
          status: "partial",
          operations: Object.freeze(receipts),
          recovery: this.#recoveryReference(journal),
        });
      }
      journal.status = "applied";
      await this.#writeJournal(journalPath, journal);
      return Object.freeze({
        schemaVersion: 1,
        proposalId: proposal.id,
        digest: proposal.digest,
        status: "applied",
        operations: Object.freeze(receipts),
      });
    } catch (error) {
      throw filesystemError(error, ".");
    } finally {
      this.#writeActive = false;
    }
  }

  async #writeJournal(path: string, journal: ChangeJournal): Promise<void> {
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, `${JSON.stringify(journal)}\n`, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporary, path);
  }

  async #readJournal(path: string): Promise<ChangeJournal | undefined> {
    try {
      const parsed = JSON.parse(await readFile(path, "utf8")) as ChangeJournal;
      if (
        parsed?.schemaVersion !== 1 ||
        typeof parsed.proposalId !== "string" ||
        typeof parsed.digest !== "string" ||
        parsed.workspaceId !== this.workspaceId ||
        !["applying", "applied", "partial", "recovered"].includes(
          parsed.status,
        ) ||
        !Number.isSafeInteger(parsed.completed) ||
        !Array.isArray(parsed.operations)
      )
        throw new SdkError(
          "ADAPTER_FAILURE",
          "Change application journal is invalid.",
        );
      return parsed;
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      )
        return undefined;
      throw filesystemError(error, ".ai-code-assistant/change-journal");
    }
  }

  #recoveryReference(journal: ChangeJournal): ChangeRecoveryReference {
    return Object.freeze({
      schemaVersion: 1,
      id: `recovery:${journal.digest}`,
      proposalId: journal.proposalId,
      digest: journal.digest,
      workspaceId: journal.workspaceId,
      completedOperations: journal.completed,
      affectedPaths: Object.freeze(
        journal.operations.map((operation) => operation.path),
      ),
    });
  }

  async reconcileChanges(): Promise<WorkspaceReconcileChangesResult> {
    const directory = resolve(
      this.#root,
      ".ai-code-assistant",
      "change-journal",
    );
    let names: string[];
    try {
      names = (await readdir(directory))
        .filter((name) => name.endsWith(".json"))
        .sort();
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      )
        return Object.freeze({
          schemaVersion: 1,
          recoveries: Object.freeze([]),
        });
      throw filesystemError(error, ".ai-code-assistant/change-journal");
    }
    const recoveries: ChangeRecoveryReference[] = [];
    for (const name of names) {
      const path = resolve(directory, name);
      const journal = await this.#readJournal(path);
      if (
        !journal ||
        journal.status === "applied" ||
        journal.status === "recovered"
      )
        continue;
      let fullyApplied = true;
      for (const operation of journal.operations) {
        const inspected = await this.inspectChange({
          resource: this.resource(operation.path),
        });
        const postMatches =
          operation.kind === "delete"
            ? !inspected.exists
            : inspected.exists && inspected.content === operation.afterContent;
        if (!postMatches) fullyApplied = false;
      }
      if (fullyApplied) {
        journal.status = "applied";
        journal.completed = journal.operations.length;
        await this.#writeJournal(path, journal);
      } else {
        journal.status = "partial";
        await this.#writeJournal(path, journal);
        recoveries.push(this.#recoveryReference(journal));
      }
    }
    return Object.freeze({
      schemaVersion: 1,
      recoveries: Object.freeze(recoveries),
    });
  }

  async recoverChange(
    request: WorkspaceRecoverChangeRequest,
  ): Promise<WorkspaceRecoverChangeReceipt> {
    const recovery = request?.recovery;
    if (
      !recovery ||
      recovery.workspaceId !== this.workspaceId ||
      recovery.id !== `recovery:${recovery.digest}`
    )
      throw new SdkError(
        "RECOVERY_CONFLICT",
        "Recovery reference is not bound to this workspace.",
      );
    if (this.#writeActive)
      throw new SdkError(
        "WORKSPACE_CONFLICT",
        "Another workspace change is already active.",
      );
    this.#writeActive = true;
    try {
      const directory = resolve(
        this.#root,
        ".ai-code-assistant",
        "change-journal",
      );
      const journalPath = resolve(directory, `${recovery.digest}.json`);
      const journal = await this.#readJournal(journalPath);
      if (
        !journal ||
        journal.proposalId !== recovery.proposalId ||
        journal.digest !== recovery.digest ||
        journal.workspaceId !== recovery.workspaceId ||
        JSON.stringify(
          journal.operations.map((operation) => operation.path),
        ) !== JSON.stringify(recovery.affectedPaths) ||
        journal.status === "applied" ||
        journal.status === "recovered"
      )
        throw new SdkError(
          "RECOVERY_CONFLICT",
          "Recovery journal does not match an interrupted change.",
        );

      const preflight = [];
      for (const operation of journal.operations) {
        const resource = this.resource(operation.path);
        const current = await this.inspectChange({ resource });
        const baseMatches =
          operation.kind === "create"
            ? !current.exists
            : current.exists &&
              current.version?.value === operation.beforeVersion?.value;
        const postMatches =
          operation.kind === "delete"
            ? !current.exists
            : current.exists &&
              (operation.afterVersion === undefined
                ? current.content === operation.afterContent
                : current.version?.value === operation.afterVersion.value);
        if (!baseMatches && !postMatches)
          throw new SdkError(
            "RECOVERY_CONFLICT",
            "Recovery would overwrite newer workspace content.",
            {
              details: {
                path: operation.path,
                expectedPostVersion:
                  operation.afterVersion?.value ?? "recorded-content",
                actualVersion: current.version?.value ?? "missing",
              },
              userAction:
                "Preserve the newer content and resolve this path manually.",
            },
          );
        preflight.push({ operation, resource, current, restore: postMatches });
      }

      const staged: Array<string | undefined> = [];
      for (const [index, item] of preflight.entries()) {
        if (
          !item.restore ||
          item.operation.kind === "create" ||
          item.operation.beforeContent === undefined
        ) {
          staged.push(undefined);
          continue;
        }
        const stagePath = resolve(
          directory,
          `${journal.digest}-recover-${index}-${randomUUID()}.stage`,
        );
        const target = resolve(this.#root, ...item.operation.path.split("/"));
        const mode = item.current.exists
          ? (await stat(target)).mode & 0o777
          : 0o600;
        await writeFile(stagePath, item.operation.beforeContent, {
          encoding: "utf8",
          flag: "wx",
          mode,
        });
        staged.push(stagePath);
      }

      const receipts = [];
      for (const [index, item] of preflight.entries()) {
        let action: "unchanged" | "restored" | "removed" = "unchanged";
        if (item.restore) {
          const target = resolve(this.#root, ...item.operation.path.split("/"));
          if (item.operation.kind === "create") {
            await unlink(target);
            action = "removed";
          } else {
            const stagePath = staged[index];
            if (!stagePath)
              throw new SdkError(
                "INTERNAL_ERROR",
                "Recovery staging content is missing.",
              );
            if (item.operation.kind === "delete") {
              await link(stagePath, target);
              await unlink(stagePath);
            } else await rename(stagePath, target);
            action = "restored";
          }
        }
        const after = await this.inspectChange({ resource: item.resource });
        receipts.push({
          schemaVersion: 1 as const,
          resource: item.resource,
          action,
          ...(item.current.version === undefined
            ? {}
            : { beforeRecoveryVersion: item.current.version }),
          ...(after.version === undefined
            ? {}
            : { afterRecoveryVersion: after.version }),
        });
      }
      journal.status = "recovered";
      await this.#writeJournal(journalPath, journal);
      return Object.freeze({
        schemaVersion: 1,
        recoveryId: recovery.id,
        digest: recovery.digest,
        status: "recovered",
        operations: Object.freeze(receipts),
      });
    } catch (error) {
      throw filesystemError(error, ".ai-code-assistant/change-journal");
    } finally {
      this.#writeActive = false;
    }
  }

  async gitState(): Promise<WorkspaceGitState> {
    const topLevel = await runGit(this.#root, ["rev-parse", "--show-toplevel"]);
    if (topLevel.code === 127)
      return this.#unavailableGitState("git-unavailable");
    if (topLevel.code !== 0)
      return this.#unavailableGitState("not-a-git-worktree");
    let canonicalTopLevel: string;
    try {
      canonicalTopLevel = await realpath(topLevel.stdout.trim());
    } catch {
      return this.#unavailableGitState("not-a-git-worktree");
    }
    if (canonicalTopLevel !== this.#root) {
      return this.#unavailableGitState("workspace-root-not-git-toplevel");
    }

    const [statusResult, branchResult, headResult] = await Promise.all([
      runGit(this.#root, [
        "status",
        "--porcelain=v1",
        "-z",
        "--untracked-files=all",
      ]),
      runGit(this.#root, ["symbolic-ref", "--quiet", "--short", "HEAD"]),
      runGit(this.#root, ["rev-parse", "--verify", "HEAD"]),
    ]);
    if (statusResult.code !== 0) {
      throw new SdkError(
        "ADAPTER_FAILURE",
        "Git could not inspect workspace state.",
      );
    }

    const records = statusResult.stdout.split("\0");
    const entries: WorkspaceGitEntry[] = [];
    let excludedEntries = 0;
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index];
      if (!record || record.length < 4) continue;
      const indexState = record[0] ?? " ";
      const worktreeState = record[1] ?? " ";
      const path = normalizeWorkspacePath(record.slice(3));
      const state = gitFileState(indexState, worktreeState);
      let originalPath: string | undefined;
      if (state === "renamed" || state === "copied") {
        index += 1;
        originalPath = records[index];
      }
      if ((await this.#policyReason(path, false)) !== undefined) {
        excludedEntries += 1;
        continue;
      }
      entries.push({
        resource: this.resource(path),
        state,
        indexState,
        worktreeState,
        ...(originalPath
          ? {
              originalResource: this.resource(
                normalizeWorkspacePath(originalPath),
              ),
            }
          : {}),
      });
    }
    entries.sort((left, right) =>
      left.resource.path.localeCompare(right.resource.path, "en"),
    );
    return Object.freeze({
      schemaVersion: 1,
      available: true,
      dirty: entries.length > 0 || excludedEntries > 0,
      ...(branchResult.code === 0 && branchResult.stdout.trim()
        ? { branch: branchResult.stdout.trim() }
        : {}),
      ...(headResult.code === 0 && headResult.stdout.trim()
        ? { head: headResult.stdout.trim() }
        : {}),
      entries: Object.freeze(entries),
      excludedEntries,
    });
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
          const reason = await this.#policyReason(path, true);
          entries.push({
            resource,
            kind: "directory",
            eligible: false,
            ...(reason === undefined ? {} : { skipReason: reason }),
          });
          if (reason === undefined) {
            const canonicalDirectory = await this.#canonicalDirectory(path);
            await walk(canonicalDirectory, path);
          }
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
      const policyReason = await this.#policyReason(resource.path, false);
      if (policyReason !== undefined) {
        return {
          resource,
          kind: "file",
          eligible: false,
          skipReason: policyReason,
        };
      }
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

  async #policyReason(
    path: string,
    directory: boolean,
  ): Promise<WorkspaceSkipReason | undefined> {
    if (HARD_EXCLUSIONS.some((pattern) => pathMatchesPattern(path, pattern))) {
      return "hard-exclusion";
    }
    if (this.#exclusions.some((pattern) => pathMatchesPattern(path, pattern))) {
      return "explicit-exclusion";
    }
    if (await this.#insideNestedWorkspace(path, directory)) {
      return "nested-workspace";
    }
    const rules = await this.#rulesForPath(path);
    let ignored = false;
    for (const rule of rules) {
      const relativePath = rule.base
        ? path.startsWith(`${rule.base}/`)
          ? path.slice(rule.base.length + 1)
          : path === rule.base
            ? ""
            : undefined
        : path;
      if (relativePath === undefined || relativePath === "") continue;
      if (rule.directoryOnly && !directory && !relativePath.includes("/")) {
        continue;
      }
      if (pathMatchesPattern(relativePath, rule.pattern)) {
        ignored = !rule.negated;
      }
    }
    return ignored ? "ignored" : undefined;
  }

  async #insideNestedWorkspace(
    path: string,
    directory: boolean,
  ): Promise<boolean> {
    const segments = path.split("/");
    const count = directory ? segments.length : segments.length - 1;
    for (let index = 1; index <= count; index += 1) {
      const ancestor = segments.slice(0, index).join("/");
      try {
        await stat(resolve(this.#root, ...ancestor.split("/"), ".git"));
        return true;
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          (error.code === "ENOENT" || error.code === "ENOTDIR")
        ) {
          continue;
        }
        throw filesystemError(error, ancestor);
      }
    }
    return false;
  }

  async #rulesForPath(path: string): Promise<readonly IgnoreRule[]> {
    const directories: string[] = [""];
    let current = dirname(path).replaceAll("\\", "/");
    while (current !== "." && current !== "") {
      directories.push(current);
      const parent = dirname(current).replaceAll("\\", "/");
      if (parent === current) break;
      current = parent;
    }
    directories.sort(
      (left, right) => left.split("/").length - right.split("/").length,
    );
    const rules: IgnoreRule[] = [];
    for (const directory of directories) {
      rules.push(...(await this.#rulesInDirectory(directory)));
    }
    return rules;
  }

  async #rulesInDirectory(directory: string): Promise<readonly IgnoreRule[]> {
    const cached = this.#ignoreRules.get(directory);
    if (cached) return cached;
    const ignorePath = resolve(
      this.#root,
      ...(directory ? directory.split("/") : []),
      ".gitignore",
    );
    let content: string;
    try {
      const buffer = await readFile(ignorePath);
      if (buffer.byteLength > DEFAULT_MAX_FILE_BYTES) {
        throw new SdkError(
          "WORKSPACE_ACCESS_DENIED",
          "Repository ignore rules exceed the supported size.",
        );
      }
      content = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error.code === "ENOENT" || error.code === "ENOTDIR")
      ) {
        this.#ignoreRules.set(directory, Object.freeze([]));
        return Object.freeze([]);
      }
      throw filesystemError(
        error,
        directory ? `${directory}/.gitignore` : ".gitignore",
      );
    }
    const rules = content
      .split(/\r?\n/)
      .map((line): IgnoreRule | undefined => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) return undefined;
        const negated = trimmed.startsWith("!");
        let pattern = (negated ? trimmed.slice(1) : trimmed).replaceAll(
          "\\",
          "/",
        );
        const directoryOnly = pattern.endsWith("/");
        if (directoryOnly) pattern = pattern.slice(0, -1);
        if (pattern.startsWith("/")) pattern = pattern.slice(1);
        if (!pattern) return undefined;
        return { base: directory, pattern, negated, directoryOnly };
      })
      .filter((rule): rule is IgnoreRule => rule !== undefined);
    const frozen = Object.freeze(rules);
    this.#ignoreRules.set(directory, frozen);
    return frozen;
  }

  #unavailableGitState(
    unavailableReason: NonNullable<WorkspaceGitState["unavailableReason"]>,
  ): WorkspaceGitState {
    return Object.freeze({
      schemaVersion: 1,
      available: false,
      dirty: false,
      entries: Object.freeze([]),
      excludedEntries: 0,
      unavailableReason,
    });
  }

  async #canonicalFile(resource: WorkspaceResourceReference): Promise<string> {
    this.#requireBinding(resource.workspaceId);
    const normalized = normalizeWorkspacePath(resource.path);
    const reason = await this.#policyReason(normalized, false);
    if (reason !== undefined) {
      throw new SdkError(
        "WORKSPACE_EXCLUDED",
        "Workspace resource is excluded by policy.",
        { details: { path: normalized, reason } },
      );
    }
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
