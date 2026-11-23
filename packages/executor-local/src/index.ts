import { createHash, randomUUID } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import {
  access,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";

import {
  SdkError,
  negotiateCommandCapabilities,
  type CommandOutputChunk,
  type CommandSpec,
  type CommandWorkspaceChange,
  type ExecuteCommandRequest,
  type ExecutionReceipt,
  type ExecutionCancellationReceipt,
  type ExecutorAdapter,
  type ExecutorCapabilities,
  type ExecutorReconcileResult,
  type ExecutionUncertainty,
} from "@ai-code-assistant/core";

export interface LocalExecutorOptions {
  root: string;
  workspaceId: string;
  bwrapPath?: string;
  allowedExecutables?: readonly string[];
  executableSearchPaths?: readonly string[];
  terminationGraceMs?: number;
}

interface ActiveExecution {
  terminate: (reason: "cancel" | "timeout") => void;
  closed: Promise<void>;
}

interface ExecutionJournal {
  schemaVersion: 1;
  executionId: string;
  specId: string;
  commandDigest: string;
  workspaceId: string;
  executable: string;
  arguments: readonly string[];
  cwd: string;
  environmentKeys: readonly string[];
  startedAt: string;
  status: "running" | "completed" | "uncertain";
  terminalStatus?: ExecutionReceipt["status"];
}

const unavailable = (reason: string): ExecutorCapabilities =>
  Object.freeze({
    contractVersion: 1,
    available: false,
    platform: process.platform === "linux" ? "linux" : "unsupported",
    isolationMode: "unavailable",
    workspaceOverlay: false,
    networkIsolation: false,
    minimalEnvironment: false,
    processTreeTermination: false,
    wallClockTimeout: false,
    outputLimit: false,
    hardCpuLimit: false,
    hardMemoryLimit: false,
    diskQuota: false,
    syscallFilter: false,
    unavailableReason: reason,
  });

function runProbe(executable: string, args: readonly string[]): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      executable,
      args,
      {
        encoding: "utf8",
        timeout: 5_000,
        maxBuffer: 16_384,
        env: { PATH: "/usr/bin:/bin", LC_ALL: "C" },
      },
      (error) => {
        if (error) rejectPromise(error);
        else resolvePromise();
      },
    );
  });
}

function sandboxBase(
  root: string,
  overlay?: { upper: string; work: string },
): string[] {
  return [
    "--unshare-all",
    "--die-with-parent",
    "--new-session",
    "--disable-userns",
    "--cap-drop",
    "ALL",
    "--clearenv",
    "--ro-bind",
    "/usr",
    "/usr",
    "--ro-bind",
    "/bin",
    "/bin",
    "--ro-bind",
    "/lib",
    "/lib",
    "--ro-bind",
    "/lib64",
    "/lib64",
    "--proc",
    "/proc",
    "--dev",
    "/dev",
    "--tmpfs",
    "/tmp",
    "--dir",
    "/home/sandbox",
    "--dir",
    "/workspace",
    "--overlay-src",
    root,
    ...(overlay === undefined
      ? ["--tmp-overlay", "/workspace"]
      : ["--overlay", overlay.upper, overlay.work, "/workspace"]),
    "--setenv",
    "PATH",
    "/usr/bin:/bin",
    "--setenv",
    "HOME",
    "/home/sandbox",
    "--setenv",
    "TMPDIR",
    "/tmp",
    "--setenv",
    "CI",
    "1",
    "--chdir",
    "/workspace",
  ];
}

export class LocalExecutorAdapter implements ExecutorAdapter {
  readonly kind = "local-bubblewrap-executor";
  readonly workspaceId: string;
  readonly #root: string;
  readonly #bwrapPath: string;
  readonly #allowedExecutables: ReadonlySet<string>;
  readonly #executableSearchPaths: readonly string[];
  readonly #terminationGraceMs: number;
  readonly #active = new Map<string, ActiveExecution>();
  #capabilities: Promise<ExecutorCapabilities> | undefined;
  #disposePromise: Promise<void> | undefined;
  #disposed = false;

  private constructor(
    root: string,
    workspaceId: string,
    bwrapPath: string,
    allowedExecutables: readonly string[],
    executableSearchPaths: readonly string[],
    terminationGraceMs: number,
  ) {
    this.#root = root;
    this.workspaceId = workspaceId;
    this.#bwrapPath = bwrapPath;
    this.#allowedExecutables = new Set(allowedExecutables);
    this.#executableSearchPaths = executableSearchPaths;
    this.#terminationGraceMs = terminationGraceMs;
  }

  static async open(
    options: LocalExecutorOptions,
  ): Promise<LocalExecutorAdapter> {
    if (!options?.root?.trim() || !options.workspaceId?.trim())
      throw new SdkError(
        "INVALID_CONFIGURATION",
        "Executor root and workspace ID are required.",
      );
    const root = await realpath(options.root).catch(() => {
      throw new SdkError(
        "WORKSPACE_NOT_FOUND",
        "Executor workspace was not found.",
      );
    });
    if (!(await stat(root)).isDirectory())
      throw new SdkError(
        "INVALID_CONFIGURATION",
        "Executor workspace root must be a directory.",
      );
    const terminationGraceMs = options.terminationGraceMs ?? 250;
    if (
      !Number.isSafeInteger(terminationGraceMs) ||
      terminationGraceMs < 1 ||
      terminationGraceMs > 10_000
    )
      throw new SdkError(
        "INVALID_CONFIGURATION",
        "Executor termination grace must be from 1 through 10000 ms.",
      );
    return new LocalExecutorAdapter(
      root,
      options.workspaceId.trim(),
      options.bwrapPath ?? "/usr/bin/bwrap",
      options.allowedExecutables ?? ["node", "npm", "npx", "pnpm"],
      options.executableSearchPaths ??
        (process.env.PATH ?? "/usr/bin:/bin").split(delimiter),
      terminationGraceMs,
    );
  }

  capabilities(): Promise<ExecutorCapabilities> {
    this.#capabilities ??= this.#probe();
    return this.#capabilities;
  }

  async execute(
    request: ExecuteCommandRequest,
    signal: AbortSignal,
  ): Promise<ExecutionReceipt> {
    if (this.#disposed)
      throw new SdkError("ADAPTER_FAILURE", "Executor is disposed.");
    if (request.spec.workspaceId !== this.workspaceId)
      throw new SdkError(
        "WORKSPACE_CONFLICT",
        "Command is not bound to this executor workspace.",
      );
    const capabilities = await this.capabilities();
    const isolation = negotiateCommandCapabilities(request.spec, capabilities);
    if (JSON.stringify(isolation) !== JSON.stringify(request.isolation))
      throw new SdkError(
        "COMMAND_POLICY_DENIED",
        "Command isolation differs from the negotiated capabilities.",
      );
    const resolved = await this.#resolveExecutable(request.spec.executable);
    const runtime = this.#runtimeMount(resolved);
    const executionId = randomUUID();
    const started = Date.now();
    const journalDirectory = join(
      this.#root,
      ".ai-code-assistant",
      "execution-journal",
    );
    await mkdir(journalDirectory, { recursive: true, mode: 0o700 });
    const journalPath = join(journalDirectory, `${executionId}.json`);
    const journal: ExecutionJournal = {
      schemaVersion: 1,
      executionId,
      specId: request.spec.id,
      commandDigest: request.spec.digest,
      workspaceId: request.spec.workspaceId,
      executable: request.spec.executable,
      arguments: request.spec.arguments,
      cwd: request.spec.cwd,
      environmentKeys: Object.freeze(
        Object.keys(request.spec.environment).sort(),
      ),
      startedAt: new Date(started).toISOString(),
      status: "running",
    };
    await this.#writeJournal(journalPath, journal);
    const beforeHost = await this.#snapshotHost();
    const scratch = await mkdtemp(join(tmpdir(), "ai-code-execution-"));
    const upper = join(scratch, "upper");
    const work = join(scratch, "work");
    await Promise.all([mkdir(upper), mkdir(work)]);
    const args = [
      ...sandboxBase(this.#root, { upper, work }),
      ...(runtime === undefined
        ? []
        : ["--ro-bind", runtime.host, runtime.sandbox]),
      "--setenv",
      "PATH",
      runtime === undefined
        ? "/usr/bin:/bin"
        : `${runtime.sandbox}/bin:/usr/bin:/bin`,
      ...Object.entries(request.spec.environment).flatMap(([key, value]) => [
        "--setenv",
        key,
        value,
      ]),
      "--chdir",
      request.spec.cwd === "."
        ? "/workspace"
        : `/workspace/${request.spec.cwd}`,
      "--",
      runtime === undefined
        ? resolved
        : `${runtime.sandbox}/bin/${request.spec.executable}`,
      ...request.spec.arguments,
    ];
    try {
      const receipt = await this.#spawnBounded(
        executionId,
        request.spec,
        isolation,
        args,
        signal,
        request.onOutput,
        started,
      );
      const [sandboxChanges, afterHost] = await Promise.all([
        this.#scanUpper(upper),
        this.#snapshotHost(),
      ]);
      const hostChanges = this.#compareSnapshots(beforeHost, afterHost);
      journal.status = "completed";
      journal.terminalStatus = receipt.status;
      await this.#writeJournal(journalPath, journal);
      return Object.freeze({
        ...receipt,
        workspaceChanges: Object.freeze([...sandboxChanges, ...hostChanges]),
      });
    } catch (error) {
      journal.status = "uncertain";
      await this.#writeJournal(journalPath, journal).catch(() => undefined);
      throw error;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  async reconcile(): Promise<ExecutorReconcileResult> {
    const directory = join(
      this.#root,
      ".ai-code-assistant",
      "execution-journal",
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
          uncertainties: Object.freeze([]),
        });
      throw new SdkError(
        "ADAPTER_FAILURE",
        "Execution journal could not be reconciled.",
      );
    }
    const uncertainties: ExecutionUncertainty[] = [];
    for (const name of names) {
      const journal = JSON.parse(
        await readFile(join(directory, name), "utf8"),
      ) as ExecutionJournal;
      if (
        journal.schemaVersion !== 1 ||
        journal.workspaceId !== this.workspaceId ||
        !["running", "completed", "uncertain"].includes(journal.status)
      )
        throw new SdkError(
          "ADAPTER_FAILURE",
          "Execution journal contains an invalid record.",
        );
      if (journal.status === "completed") continue;
      uncertainties.push(
        Object.freeze({
          schemaVersion: 1,
          id: `uncertain:${journal.executionId}`,
          executionId: journal.executionId,
          specId: journal.specId,
          commandDigest: journal.commandDigest,
          workspaceId: journal.workspaceId,
          executable: journal.executable,
          arguments: Object.freeze([...journal.arguments]),
          cwd: journal.cwd,
          startedAt: journal.startedAt,
          reason:
            journal.status === "running"
              ? "interrupted"
              : "transport-uncertain",
        }),
      );
    }
    return Object.freeze({
      schemaVersion: 1,
      uncertainties: Object.freeze(uncertainties),
    });
  }

  async #writeJournal(path: string, journal: ExecutionJournal): Promise<void> {
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, `${JSON.stringify(journal)}\n`, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    await rename(temporary, path);
  }

  async #snapshotHost(): Promise<Map<string, string>> {
    const snapshot = new Map<string, string>();
    const visit = async (directory: string): Promise<void> => {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const absolute = join(directory, entry.name);
        const path = relative(this.#root, absolute).replaceAll("\\", "/");
        if (
          path === ".git" ||
          path.startsWith(".git/") ||
          path === ".ai-code-assistant" ||
          path.startsWith(".ai-code-assistant/") ||
          path === "node_modules" ||
          path.startsWith("node_modules/")
        )
          continue;
        if (entry.isDirectory()) await visit(absolute);
        else if (entry.isFile()) {
          const metadata = await stat(absolute);
          snapshot.set(
            path,
            metadata.size <= 1_048_576
              ? createHash("sha256")
                  .update(await readFile(absolute))
                  .digest("hex")
              : `${metadata.size}:${metadata.mtimeMs}`,
          );
        } else snapshot.set(path, `special:${entry.name}`);
      }
    };
    await visit(this.#root);
    return snapshot;
  }

  #compareSnapshots(
    before: ReadonlyMap<string, string>,
    after: ReadonlyMap<string, string>,
  ): CommandWorkspaceChange[] {
    const paths = new Set([...before.keys(), ...after.keys()]);
    return [...paths].sort().flatMap((path): CommandWorkspaceChange[] => {
      if (!before.has(path)) return [{ path, kind: "created", scope: "host" }];
      if (!after.has(path)) return [{ path, kind: "deleted", scope: "host" }];
      if (before.get(path) !== after.get(path))
        return [{ path, kind: "modified", scope: "host" }];
      return [];
    });
  }

  async #scanUpper(upper: string): Promise<CommandWorkspaceChange[]> {
    const changes: CommandWorkspaceChange[] = [];
    const visit = async (directory: string): Promise<void> => {
      for (const name of await readdir(directory)) {
        const absolute = join(directory, name);
        const path = relative(upper, absolute).replaceAll("\\", "/");
        const metadata = await lstat(absolute);
        if (metadata.isDirectory()) {
          await visit(absolute);
          continue;
        }
        if (metadata.isCharacterDevice()) {
          changes.push({ path, kind: "deleted", scope: "sandbox" });
          continue;
        }
        let kind: CommandWorkspaceChange["kind"] = "created";
        const hostPath = join(this.#root, ...path.split("/"));
        try {
          const hostMetadata = await lstat(hostPath);
          kind = "modified";
          if (metadata.isFile() && hostMetadata.isFile()) {
            const [inside, outside] = await Promise.all([
              readFile(absolute),
              readFile(hostPath),
            ]);
            if (inside.equals(outside)) continue;
          }
        } catch {
          // A missing host path is a sandbox-created resource.
        }
        changes.push({ path, kind, scope: "sandbox" });
      }
    };
    await visit(upper);
    return changes.sort((left, right) => left.path.localeCompare(right.path));
  }

  async cancel(
    executionId: string,
    reason?: string,
  ): Promise<ExecutionCancellationReceipt> {
    const active = this.#active.get(executionId);
    active?.terminate("cancel");
    return Object.freeze({
      schemaVersion: 1,
      executionId,
      found: active !== undefined,
      requestedAt: new Date().toISOString(),
      ...(reason === undefined ? {} : { reason }),
    });
  }

  dispose(): Promise<void> {
    this.#disposePromise ??= (async () => {
      this.#disposed = true;
      const active = [...this.#active.values()];
      for (const execution of active) execution.terminate("cancel");
      await Promise.all(active.map((execution) => execution.closed));
    })();
    return this.#disposePromise;
  }

  async #resolveExecutable(name: string): Promise<string> {
    if (!this.#allowedExecutables.has(name))
      throw new SdkError(
        "COMMAND_POLICY_DENIED",
        "Command executable is not allowed by executor policy.",
        { details: { executable: name } },
      );
    for (const directory of this.#executableSearchPaths) {
      const candidate = join(directory, name);
      try {
        await access(candidate);
        return candidate;
      } catch {
        // Continue through the bounded configured search path.
      }
    }
    throw new SdkError(
      "EXECUTOR_UNAVAILABLE",
      "Allowed executable was not found.",
      {
        details: { executable: name },
      },
    );
  }

  #runtimeMount(
    executable: string,
  ): { host: string; sandbox: string } | undefined {
    if (
      executable.startsWith("/usr/") ||
      executable.startsWith("/bin/") ||
      executable.startsWith("/lib/") ||
      executable.startsWith("/lib64/")
    )
      return undefined;
    return { host: dirname(dirname(executable)), sandbox: "/runtime/command" };
  }

  #spawnBounded(
    executionId: string,
    spec: CommandSpec,
    isolation: ExecuteCommandRequest["isolation"],
    args: readonly string[],
    signal: AbortSignal,
    onOutput: ((chunk: CommandOutputChunk) => void) | undefined,
    started: number,
  ): Promise<ExecutionReceipt> {
    return new Promise((resolvePromise, rejectPromise) => {
      const child = spawn(this.#bwrapPath, args, {
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: { PATH: "/usr/bin:/bin", LC_ALL: "C" },
      });
      let stdout = "";
      let stderr = "";
      let capturedBytes = 0;
      let omittedBytes = 0;
      let index = 0;
      let timedOut = false;
      let cancelled = false;
      let forceTimer: ReturnType<typeof setTimeout> | undefined;
      let resolveClosed!: () => void;
      const closed = new Promise<void>((resolve) => {
        resolveClosed = resolve;
      });
      const redact = (text: string): string => {
        let result = text;
        for (const value of Object.values(spec.environment))
          if (value.length >= 4)
            result = result.replaceAll(value, "[REDACTED]");
        return result.replace(
          /\b(?:ghp|sk|AIza)[-_A-Za-z0-9]{12,}\b/g,
          "[REDACTED]",
        );
      };
      const capture = (stream: "stdout" | "stderr", data: Buffer): void => {
        const safe = Buffer.from(redact(data.toString("utf8")), "utf8");
        const remaining = Math.max(0, spec.outputLimitBytes - capturedBytes);
        const accepted = safe.subarray(0, remaining);
        omittedBytes += safe.byteLength - accepted.byteLength;
        if (accepted.byteLength === 0) return;
        capturedBytes += accepted.byteLength;
        const text = accepted.toString("utf8");
        if (stream === "stdout") stdout += text;
        else stderr += text;
        onOutput?.(
          Object.freeze({
            schemaVersion: 1,
            executionId,
            stream,
            index,
            text,
            byteLength: accepted.byteLength,
          }),
        );
        index += 1;
      };
      child.stdout.on("data", (data: Buffer) => capture("stdout", data));
      child.stderr.on("data", (data: Buffer) => capture("stderr", data));
      const terminate = (reason: "timeout" | "cancel"): void => {
        if (timedOut || cancelled) return;
        if (reason === "timeout") timedOut = true;
        else cancelled = true;
        if (child.pid !== undefined) {
          try {
            process.kill(-child.pid, "SIGTERM");
          } catch {
            child.kill("SIGTERM");
          }
          forceTimer = setTimeout(() => {
            try {
              process.kill(-(child.pid ?? 0), "SIGKILL");
            } catch {
              child.kill("SIGKILL");
            }
          }, this.#terminationGraceMs);
        }
      };
      this.#active.set(executionId, { terminate, closed });
      const timer = setTimeout(() => terminate("timeout"), spec.timeoutMs);
      const abort = () => terminate("cancel");
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
      child.once("error", (error) => {
        clearTimeout(timer);
        if (forceTimer !== undefined) clearTimeout(forceTimer);
        signal.removeEventListener("abort", abort);
        this.#active.delete(executionId);
        resolveClosed();
        rejectPromise(
          new SdkError(
            "EXECUTOR_UNAVAILABLE",
            "Sandbox process could not start.",
            {
              details: {
                cause: (error as NodeJS.ErrnoException).code ?? "spawn-failed",
              },
            },
          ),
        );
      });
      child.once("close", (code, terminationSignal) => {
        clearTimeout(timer);
        if (forceTimer !== undefined) clearTimeout(forceTimer);
        signal.removeEventListener("abort", abort);
        this.#active.delete(executionId);
        resolveClosed();
        const ended = Date.now();
        resolvePromise(
          Object.freeze({
            schemaVersion: 1,
            id: executionId,
            command: Object.freeze({
              specId: spec.id,
              digest: spec.digest,
              workspaceId: spec.workspaceId,
              executable: spec.executable,
              arguments: spec.arguments,
              cwd: spec.cwd,
              environmentKeys: Object.freeze(
                Object.keys(spec.environment).sort(),
              ),
              timeoutMs: spec.timeoutMs,
              outputLimitBytes: spec.outputLimitBytes,
            }),
            status: timedOut
              ? "timed-out"
              : cancelled
                ? "cancelled"
                : code === 0
                  ? "passed"
                  : "failed",
            startedAt: new Date(started).toISOString(),
            endedAt: new Date(ended).toISOString(),
            durationMs: ended - started,
            exitCode: code,
            ...(terminationSignal === null
              ? {}
              : { signal: terminationSignal }),
            output: Object.freeze({
              stdout,
              stderr,
              capturedBytes,
              omittedBytes,
              truncated: omittedBytes > 0,
            }),
            isolation,
            workspaceChanges: Object.freeze([]),
          }),
        );
      });
    });
  }

  async #probe(): Promise<ExecutorCapabilities> {
    if (process.platform !== "linux")
      return unavailable("unsupported-platform");
    try {
      await access(this.#bwrapPath);
      const marker = `.executor-probe-${randomUUID()}`;
      await runProbe(this.#bwrapPath, [
        ...sandboxBase(this.#root),
        "--",
        "/usr/bin/touch",
        resolve("/workspace", marker),
      ]);
      try {
        await access(resolve(this.#root, marker));
        return unavailable("workspace-overlay-persisted-probe-write");
      } catch {
        // Expected: the disposable overlay must discard the marker.
      }
      return Object.freeze({
        contractVersion: 1,
        available: true,
        platform: "linux",
        isolationMode: "bubblewrap",
        workspaceOverlay: true,
        networkIsolation: true,
        minimalEnvironment: true,
        processTreeTermination: true,
        wallClockTimeout: true,
        outputLimit: true,
        hardCpuLimit: false,
        hardMemoryLimit: false,
        diskQuota: false,
        syscallFilter: false,
      });
    } catch {
      return unavailable("bubblewrap-probe-failed");
    }
  }
}

export function openLocalExecutor(
  options: LocalExecutorOptions,
): Promise<LocalExecutorAdapter> {
  return LocalExecutorAdapter.open(options);
}
