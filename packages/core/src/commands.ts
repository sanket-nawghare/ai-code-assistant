import { SdkError } from "./errors.js";
import { createApprovalRequest } from "./approval.js";
import type {
  ApprovalRequest,
  CommandIsolationRequest,
  CommandPreview,
  CommandSpec,
  CommandNegotiatedIsolation,
  CreateCommandSpecInput,
  ExecutorCapabilities,
  ExecutionReceipt,
  ModelCommandProposal,
  ProviderToolDefinition,
} from "./types.js";

export function formatExecutionEvidence(receipt: ExecutionReceipt): string {
  return JSON.stringify({
    trust: "untrusted-command-output",
    commandId: receipt.command.specId,
    digest: receipt.command.digest,
    status: receipt.status,
    exitCode: receipt.exitCode,
    signal: receipt.signal,
    durationMs: receipt.durationMs,
    stdout: receipt.output.stdout,
    stderr: receipt.output.stderr,
    capturedBytes: receipt.output.capturedBytes,
    truncated: receipt.output.truncated,
    omittedBytes: receipt.output.omittedBytes,
    workspaceChanges: receipt.workspaceChanges,
  });
}

export const COMMAND_PROPOSAL_TOOL: ProviderToolDefinition = Object.freeze({
  type: "function",
  name: "command_propose",
  description:
    "Propose one shell-free project validation command based on inspected repository configuration and the user's requested change. Execution always requires host approval.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["rationale", "executable", "arguments"],
    properties: {
      rationale: { type: "string" },
      executable: { type: "string" },
      arguments: { type: "array", items: { type: "string" }, maxItems: 64 },
      cwd: { type: "string" },
      environment: {
        type: "object",
        additionalProperties: { type: "string" },
      },
      timeoutMs: { type: "integer", minimum: 1, maximum: 600000 },
      outputLimitBytes: {
        type: "integer",
        minimum: 1,
        maximum: 1048576,
      },
    },
  },
});

export function commandSpecFromModelProposal(
  workspaceId: string,
  proposal: ModelCommandProposal,
  outputLimitBytes: number,
): Promise<CommandSpec> {
  if (typeof proposal !== "object" || proposal === null)
    throw new SdkError(
      "COMMAND_INVALID",
      "Command proposal must be an object.",
    );
  return createCommandSpec({
    workspaceId,
    rationale: proposal.rationale,
    executable: proposal.executable,
    ...(proposal.arguments === undefined
      ? {}
      : { arguments: proposal.arguments }),
    ...(proposal.cwd === undefined ? {} : { cwd: proposal.cwd }),
    ...(proposal.environment === undefined
      ? {}
      : { environment: proposal.environment }),
    ...(proposal.timeoutMs === undefined
      ? {}
      : { timeoutMs: proposal.timeoutMs }),
    outputLimitBytes: Math.min(
      proposal.outputLimitBytes ?? outputLimitBytes,
      outputLimitBytes,
    ),
    ...(proposal.isolation === undefined
      ? {}
      : { isolation: proposal.isolation }),
  });
}

const DEFAULT_ISOLATION: CommandIsolationRequest = Object.freeze({
  filesystem: "workspace-overlay",
  network: "none",
  environment: "minimal",
  process: "isolated-tree",
});
const FORBIDDEN_EXECUTABLES = new Set([
  "bash",
  "cmd",
  "dash",
  "fish",
  "powershell",
  "pwsh",
  "sh",
  "zsh",
]);
const SENSITIVE_ENVIRONMENT =
  /(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|CREDENTIAL|COOKIE|AUTH|PROXY|SSH|GPG|AWS|AZURE|GOOGLE|GEMINI|OPENAI)/i;

function validateRelativeCwd(value: string): void {
  if (
    value === "." ||
    (value.length > 0 &&
      value.length <= 512 &&
      !value.includes("\0") &&
      !value.includes("\\") &&
      !value.startsWith("/") &&
      !/^[A-Za-z]:/.test(value) &&
      value
        .split("/")
        .every(
          (segment) => segment !== "" && segment !== "." && segment !== "..",
        ))
  )
    return;
  throw new SdkError(
    "COMMAND_INVALID",
    "Command cwd must be a normalized workspace-relative POSIX path.",
  );
}

function validateCommandEffect(effect: {
  executable: string;
  arguments: readonly string[];
  cwd: string;
  environment: Readonly<Record<string, string>>;
  timeoutMs: number;
  outputLimitBytes: number;
  isolation: CommandIsolationRequest;
}): void {
  if (
    typeof effect.executable !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/.test(effect.executable) ||
    FORBIDDEN_EXECUTABLES.has(effect.executable.toLowerCase())
  )
    throw new SdkError(
      "COMMAND_INVALID",
      "Command executable must be one shell-free program name.",
    );
  if (
    !Array.isArray(effect.arguments) ||
    effect.arguments.length > 64 ||
    effect.arguments.some(
      (argument) =>
        typeof argument !== "string" ||
        argument.length > 4096 ||
        argument.includes("\0"),
    )
  )
    throw new SdkError(
      "COMMAND_INVALID",
      "Command arguments must be a bounded string array.",
    );
  validateRelativeCwd(effect.cwd);
  if (
    Object.keys(effect.environment).length > 16 ||
    Object.entries(effect.environment).some(
      ([key, value]) =>
        !/^[A-Z_][A-Z0-9_]{0,63}$/.test(key) ||
        SENSITIVE_ENVIRONMENT.test(key) ||
        typeof value !== "string" ||
        value.length > 4096 ||
        value.includes("\0"),
    )
  )
    throw new SdkError(
      "COMMAND_POLICY_DENIED",
      "Command environment contains a prohibited or malformed entry.",
    );
  if (
    !Number.isSafeInteger(effect.timeoutMs) ||
    effect.timeoutMs < 1 ||
    effect.timeoutMs > 600_000 ||
    !Number.isSafeInteger(effect.outputLimitBytes) ||
    effect.outputLimitBytes < 1 ||
    effect.outputLimitBytes > 1_048_576
  )
    throw new SdkError(
      "COMMAND_INVALID",
      "Command time or output limit is outside the supported range.",
    );
  if (
    effect.isolation.filesystem !== "workspace-overlay" ||
    effect.isolation.network !== "none" ||
    effect.isolation.environment !== "minimal" ||
    effect.isolation.process !== "isolated-tree" ||
    [
      effect.isolation.hardCpuLimit,
      effect.isolation.hardMemoryLimit,
      effect.isolation.diskQuota,
      effect.isolation.syscallFilter,
    ].some((value) => value !== undefined && typeof value !== "boolean")
  )
    throw new SdkError(
      "COMMAND_INVALID",
      "Command isolation request is malformed.",
    );
}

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
  validateCommandEffect(effect);
  const digest = await sha256(canonicalize(effect));
  return Object.freeze({
    ...effect,
    id: globalThis.crypto.randomUUID(),
    digest,
    createdAt: new Date().toISOString(),
  });
}

function displayArgument(value: string): string {
  return JSON.stringify(value);
}

export function createCommandPreview(spec: CommandSpec): CommandPreview {
  const environmentKeys = Object.freeze(Object.keys(spec.environment).sort());
  return Object.freeze({
    schemaVersion: 1,
    spec,
    display: [spec.executable, ...spec.arguments.map(displayArgument)].join(
      " ",
    ),
    environmentKeys,
    warning:
      "Repository commands execute untrusted project code inside the requested sandbox.",
  });
}

export function createCommandApprovalRequest(input: {
  spec: CommandSpec;
  sessionId: string;
  runId: string;
  expiresInMs: number;
}): Promise<ApprovalRequest> {
  const preview = createCommandPreview(input.spec);
  return createApprovalRequest({
    operationId: input.spec.id,
    sessionId: input.sessionId,
    runId: input.runId,
    kind: "command.execute",
    payload: {
      summary: input.spec.rationale,
      effect: {
        commandDigest: input.spec.digest,
        workspaceId: input.spec.workspaceId,
        executable: input.spec.executable,
        arguments: JSON.stringify(input.spec.arguments),
        cwd: input.spec.cwd,
        environmentKeys: JSON.stringify(preview.environmentKeys),
        environmentDigest: "bound-in-command-digest",
        timeoutMs: String(input.spec.timeoutMs),
        outputLimitBytes: String(input.spec.outputLimitBytes),
        isolation: JSON.stringify(input.spec.isolation),
      },
    },
    expiresInMs: input.expiresInMs,
  });
}

export function negotiateCommandCapabilities(
  spec: CommandSpec,
  capabilities: ExecutorCapabilities,
): CommandNegotiatedIsolation {
  const mandatory =
    capabilities.available &&
    capabilities.platform === "linux" &&
    capabilities.isolationMode === "bubblewrap" &&
    capabilities.workspaceOverlay &&
    capabilities.networkIsolation &&
    capabilities.minimalEnvironment &&
    capabilities.processTreeTermination &&
    capabilities.wallClockTimeout &&
    capabilities.outputLimit;
  const unsupportedRequested =
    (spec.isolation.hardCpuLimit === true && !capabilities.hardCpuLimit) ||
    (spec.isolation.hardMemoryLimit === true &&
      !capabilities.hardMemoryLimit) ||
    (spec.isolation.diskQuota === true && !capabilities.diskQuota) ||
    (spec.isolation.syscallFilter === true && !capabilities.syscallFilter);
  if (!mandatory || unsupportedRequested)
    throw new SdkError(
      "EXECUTOR_UNAVAILABLE",
      "Requested command isolation cannot be enforced.",
      {
        details: {
          isolationMode: capabilities.isolationMode,
          unavailableReason:
            capabilities.unavailableReason ??
            (unsupportedRequested
              ? "requested-hardening-not-supported"
              : "mandatory-isolation-not-supported"),
        },
        userAction:
          "Use a supported Linux Bubblewrap host or request only enforced capabilities.",
      },
    );
  return Object.freeze({
    mode: "bubblewrap",
    workspaceOverlay: true,
    networkIsolation: true,
    minimalEnvironment: true,
    processTreeTermination: true,
    wallClockTimeout: true,
    outputLimit: true,
    hardCpuLimit: capabilities.hardCpuLimit,
    hardMemoryLimit: capabilities.hardMemoryLimit,
    diskQuota: capabilities.diskQuota,
    syscallFilter: capabilities.syscallFilter,
  });
}
