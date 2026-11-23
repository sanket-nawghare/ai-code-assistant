import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { access, realpath, stat } from "node:fs/promises";
import { resolve } from "node:path";

import {
  SdkError,
  type ExecutorAdapter,
  type ExecutorCapabilities,
} from "@ai-code-assistant/core";

export interface LocalExecutorOptions {
  root: string;
  workspaceId: string;
  bwrapPath?: string;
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

function sandboxBase(root: string): string[] {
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
    "--tmp-overlay",
    "/workspace",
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
  #capabilities: Promise<ExecutorCapabilities> | undefined;

  private constructor(root: string, workspaceId: string, bwrapPath: string) {
    this.#root = root;
    this.workspaceId = workspaceId;
    this.#bwrapPath = bwrapPath;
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
    return new LocalExecutorAdapter(
      root,
      options.workspaceId.trim(),
      options.bwrapPath ?? "/usr/bin/bwrap",
    );
  }

  capabilities(): Promise<ExecutorCapabilities> {
    this.#capabilities ??= this.#probe();
    return this.#capabilities;
  }

  async #probe(): Promise<ExecutorCapabilities> {
    if (process.platform !== "linux")
      return unavailable("unsupported-platform");
    try {
      await access(this.#bwrapPath);
      const marker = `.executor-probe-${randomUUID()}`;
      await runProbe(this.#bwrapPath, [
        ...sandboxBase(this.#root),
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
