import { SdkError } from "./errors.js";
import type {
  CommandIsolationRequest,
  CommandSpec,
  CreateCommandSpecInput,
} from "./types.js";

const DEFAULT_ISOLATION: CommandIsolationRequest = Object.freeze({
  filesystem: "workspace-overlay",
  network: "none",
  environment: "minimal",
  process: "isolated-tree",
});

function canonicalize(value: unknown): string {
  if (Array.isArray(value))
    return `[${value.map((entry) => canonicalize(entry)).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

async function sha256(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function createCommandSpec(
  input: CreateCommandSpecInput,
): Promise<CommandSpec> {
  const arguments_ = Object.freeze([...(input.arguments ?? [])]);
  const environment = Object.freeze({ ...(input.environment ?? {}) });
  const isolation = Object.freeze({
    ...DEFAULT_ISOLATION,
    ...(input.isolation ?? {}),
  });
  const effect = {
    schemaVersion: 1 as const,
    workspaceId: input.workspaceId,
    rationale: input.rationale,
    executable: input.executable,
    arguments: arguments_,
    cwd: input.cwd ?? ".",
    environment,
    timeoutMs: input.timeoutMs ?? 120_000,
    outputLimitBytes: input.outputLimitBytes ?? 262_144,
    isolation,
  };
  if (!effect.workspaceId.trim() || !effect.rationale.trim())
    throw new SdkError(
      "COMMAND_INVALID",
      "Command workspace and rationale are required.",
    );
  const digest = await sha256(canonicalize(effect));
  return Object.freeze({
    ...effect,
    id: globalThis.crypto.randomUUID(),
    digest,
    createdAt: new Date().toISOString(),
  });
}
