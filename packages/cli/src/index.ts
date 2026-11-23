import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

import {
  createAssistant,
  SdkError,
  type ChangeRecoveryReference,
  type ExecutorAdapter,
  type ProviderAdapter,
  type RunEvent,
  type RunResult,
  type SessionStore,
  type WorkspaceAdapter,
} from "@ai-code-assistant/core";
import { openLocalExecutor } from "@ai-code-assistant/executor-local";
import {
  createGeminiProvider,
  DEFAULT_GEMINI_MODEL,
} from "@ai-code-assistant/provider-gemini";
import { openLocalSessionStore } from "@ai-code-assistant/storage-local";
import { openLocalWorkspace } from "@ai-code-assistant/workspace-local";

export const CLI_PACKAGE_NAME = "ai-code-assistant" as const;

export const CLI_EXIT = Object.freeze({
  success: 0,
  failure: 1,
  usage: 2,
  authentication: 3,
  provider: 4,
  interrupted: 130,
});

export interface CliWriter {
  write(chunk: string): unknown;
}

export interface CliProviderConfig {
  provider: "gemini";
  apiKey: string;
  model: string;
}

export interface CliDependencies {
  environment?: Readonly<Record<string, string | undefined>>;
  cwd?: string;
  stdout?: CliWriter;
  stderr?: CliWriter;
  signal?: AbortSignal;
  readTextFile?: (path: string) => Promise<string>;
  createProvider?: (config: CliProviderConfig) => ProviderAdapter;
  openWorkspace?: (
    root: string,
    exclude?: readonly string[],
  ) => Promise<{ adapter: WorkspaceAdapter; workspaceId: string }>;
  openSessionStore?: (directory: string) => Promise<SessionStore>;
  openExecutor?: (input: {
    root: string;
    workspaceId: string;
  }) => Promise<ExecutorAdapter>;
}

interface ParsedArguments {
  prompt?: string;
  provider?: string;
  model?: string;
  envFile: string;
  workspace: string;
  sessionDir?: string;
  json: boolean;
  preview: boolean;
  apply: boolean;
  validate: boolean;
  approve: boolean;
  deny: boolean;
  recover?: string;
  help: boolean;
}

const HELP = `Usage: ai-code-assistant [options] <question>

Options:
  --prompt <text>       Prompt text (alternative to positional input)
  --provider <name>    Provider wrapper (default: gemini)
  --model <name>       Provider model
  --workspace <path>   Repository directory (default: current directory)
  --session-dir <path> Persist session metadata in an explicit local directory
  --env-file <path>    Environment file (default: .env)
  --json               Emit newline-delimited JSON
  --preview            Request an edit preview without writing files
  --apply              Request and apply an approved edit
  --validate           Suggest and run an approved validation command
  --recover <id>       Recover one interrupted change by recovery ID or digest
  --approve            Approve the displayed write once
  --deny               Explicitly deny a proposed write
  --help                Show this help
`;

function parseArguments(args: readonly string[]): ParsedArguments {
  const parsed: ParsedArguments = {
    envFile: ".env",
    workspace: ".",
    json: false,
    preview: false,
    apply: false,
    validate: false,
    approve: false,
    deny: false,
    help: false,
  };
  const positional: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--json") parsed.json = true;
    else if (argument === "--preview") parsed.preview = true;
    else if (argument === "--apply") parsed.apply = true;
    else if (argument === "--validate") parsed.validate = true;
    else if (argument === "--approve") parsed.approve = true;
    else if (argument === "--deny") parsed.deny = true;
    else if (argument === "--help" || argument === "-h") parsed.help = true;
    else if (
      argument === "--prompt" ||
      argument === "--provider" ||
      argument === "--model" ||
      argument === "--workspace" ||
      argument === "--session-dir" ||
      argument === "--env-file" ||
      argument === "--recover"
    ) {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) {
        throw new SdkError("INVALID_INPUT", `${argument} requires a value.`);
      }
      index += 1;
      if (argument === "--prompt") parsed.prompt = value;
      else if (argument === "--provider") parsed.provider = value;
      else if (argument === "--model") parsed.model = value;
      else if (argument === "--workspace") parsed.workspace = value;
      else if (argument === "--session-dir") parsed.sessionDir = value;
      else if (argument === "--recover") parsed.recover = value;
      else parsed.envFile = value;
    } else if (argument?.startsWith("-")) {
      throw new SdkError("INVALID_INPUT", `Unknown option: ${argument}`);
    } else if (argument !== undefined) positional.push(argument);
  }
  if (parsed.prompt && positional.length > 0) {
    throw new SdkError(
      "INVALID_INPUT",
      "Use either --prompt or positional prompt text, not both.",
    );
  }
  parsed.prompt ??= positional.join(" ");
  const writeModes =
    Number(parsed.preview) + Number(parsed.apply) + Number(!!parsed.recover);
  if (writeModes > 1)
    throw new SdkError(
      "INVALID_INPUT",
      "Use only one of --preview, --apply, or --recover.",
    );
  if (parsed.approve && parsed.deny)
    throw new SdkError("INVALID_INPUT", "Use either --approve or --deny.");
  if (parsed.preview && parsed.validate)
    throw new SdkError(
      "INVALID_INPUT",
      "--validate can be used alone or with --apply, not with --preview.",
    );
  if ((parsed.approve || parsed.deny) && writeModes === 0 && !parsed.validate)
    throw new SdkError(
      "INVALID_INPUT",
      "--approve and --deny require an editing, recovery, or validation mode.",
    );
  return parsed;
}

function parseEnvFile(content: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const sourceLine of content.split(/\r?\n/)) {
    const line = sourceLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(
      line,
    );
    if (!match) continue;
    const key = match[1];
    let value = match[2] ?? "";
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    if (key) values[key] = value;
  }
  return values;
}

async function loadEnvironment(
  path: string,
  current: Readonly<Record<string, string | undefined>>,
  readTextFile: (path: string) => Promise<string>,
): Promise<Record<string, string | undefined>> {
  let fromFile: Record<string, string> = {};
  try {
    fromFile = parseEnvFile(await readTextFile(path));
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== "ENOENT"
    ) {
      throw new SdkError(
        "INVALID_CONFIGURATION",
        `Cannot read env file: ${path}`,
      );
    }
  }
  return { ...fromFile, ...current };
}

function providerConfig(
  parsed: ParsedArguments,
  environment: Readonly<Record<string, string | undefined>>,
): CliProviderConfig {
  const provider =
    parsed.provider ?? environment.AI_CODE_ASSISTANT_PROVIDER ?? "gemini";
  if (provider !== "gemini") {
    throw new SdkError(
      "UNSUPPORTED_CAPABILITY",
      `Provider wrapper is not installed: ${provider}`,
      { userAction: "Set AI_CODE_ASSISTANT_PROVIDER=gemini." },
    );
  }
  const apiKey = environment.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new SdkError(
      "INVALID_CONFIGURATION",
      "GEMINI_API_KEY is required for the Gemini provider.",
      { userAction: "Add GEMINI_API_KEY to .env or the process environment." },
    );
  }
  return {
    provider,
    apiKey,
    model:
      parsed.model ??
      environment.AI_CODE_ASSISTANT_MODEL ??
      DEFAULT_GEMINI_MODEL,
  };
}

function writeJson(writer: CliWriter, value: unknown): void {
  writer.write(`${JSON.stringify(value)}\n`);
}

function renderEvent(event: RunEvent, json: boolean, stdout: CliWriter): void {
  if (json) writeJson(stdout, { kind: "event", event });
  else if (event.type === "message.delta") stdout.write(event.payload.text);
  else if (event.type === "patch.proposed") {
    stdout.write(`\nProposed change: ${event.payload.proposal.rationale}\n`);
    for (const diff of event.payload.proposal.diffs)
      stdout.write(`\n${diff.unified}`);
  } else if (event.type === "patch.applied") {
    stdout.write(
      `\nApplied ${event.payload.receipt.operations.length} reviewed operation(s).\n`,
    );
  } else if (event.type === "patch.recovered") {
    stdout.write(
      `\nRecovered ${event.payload.receipt.operations.length} operation(s).\n`,
    );
  } else if (event.type === "command.proposed") {
    stdout.write(
      `\nProposed validation: ${event.payload.preview.display}\n${event.payload.preview.warning}\n`,
    );
  } else if (event.type === "command.output") {
    stdout.write(event.payload.chunk.text);
  } else if (event.type === "command.completed") {
    stdout.write(
      `\nValidation ${event.payload.receipt.status} (exit ${event.payload.receipt.exitCode ?? "none"}).\n`,
    );
  }
}

function renderResult(
  result: RunResult,
  json: boolean,
  stdout: CliWriter,
  stderr: CliWriter,
): void {
  if (json) writeJson(stdout, { kind: "result", result });
  else if (result.status === "completed") {
    stdout.write("\n");
    if (result.references.length > 0) {
      stdout.write("\nSources:\n");
      for (const reference of result.references) {
        stdout.write(
          `- ${reference.resource.path}:${reference.startLine}-${reference.endLine} [${reference.status}]\n`,
        );
      }
    }
    for (const change of result.changes) {
      if (change.validation.status === "not-run")
        stdout.write(`\nValidation not run: ${change.validation.reason}\n`);
      else
        stdout.write(
          `\nValidation ${change.validation.status}: ${change.validation.evidence}\n`,
        );
    }
  } else {
    stderr.write(`${result.error?.message ?? result.summary}\n`);
    if (
      result.error?.code === "CHANGE_CONFLICT" ||
      result.error?.code === "RECOVERY_CONFLICT"
    ) {
      if (result.error.details?.path)
        stderr.write(`Path: ${result.error.details.path}\n`);
      if (result.error.userAction)
        stderr.write(`Action: ${result.error.userAction}\n`);
    }
  }
}

function exitForResult(result: RunResult): number {
  if (result.status === "completed") return CLI_EXIT.success;
  if (result.status === "cancelled") return CLI_EXIT.interrupted;
  if (result.error?.code === "PROVIDER_AUTHENTICATION") {
    return CLI_EXIT.authentication;
  }
  if (result.error?.code.startsWith("PROVIDER_")) return CLI_EXIT.provider;
  return CLI_EXIT.failure;
}

function renderTopLevelError(
  error: unknown,
  json: boolean,
  stderr: CliWriter,
): number {
  const normalized =
    error instanceof SdkError
      ? error
      : new SdkError("INTERNAL_ERROR", "The CLI failed unexpectedly.");
  if (json) writeJson(stderr, { kind: "error", error: normalized.toJSON() });
  else stderr.write(`${normalized.message}\n`);
  if (normalized.code === "PROVIDER_AUTHENTICATION") {
    return CLI_EXIT.authentication;
  }
  if (normalized.code.startsWith("PROVIDER_")) return CLI_EXIT.provider;
  if (
    normalized.code === "INVALID_CONFIGURATION" ||
    normalized.code === "INVALID_INPUT" ||
    normalized.code === "UNSUPPORTED_CAPABILITY"
  ) {
    return CLI_EXIT.usage;
  }
  return CLI_EXIT.failure;
}

export async function runCli(
  args: readonly string[],
  dependencies: CliDependencies = {},
): Promise<number> {
  const stdout = dependencies.stdout ?? process.stdout;
  const stderr = dependencies.stderr ?? process.stderr;
  let json = args.includes("--json");
  try {
    const parsed = parseArguments(args);
    json = parsed.json;
    if (parsed.help) {
      stdout.write(HELP);
      return CLI_EXIT.success;
    }
    if (!parsed.prompt?.trim() && !parsed.recover) {
      throw new SdkError("INVALID_INPUT", "A prompt is required.");
    }
    const cwd = dependencies.cwd ?? process.cwd();
    const environment = await loadEnvironment(
      resolve(cwd, parsed.envFile),
      dependencies.environment ?? process.env,
      dependencies.readTextFile ?? ((path) => readFile(path, "utf8")),
    );
    const provider = parsed.recover
      ? {
          kind: "recovery-only",
          async capabilities() {
            return { contractVersion: 1 as const, streaming: true };
          },
          stream(): never {
            throw new SdkError(
              "INTERNAL_ERROR",
              "Recovery unexpectedly invoked a model provider.",
            );
          },
        }
      : (() => {
          const config = providerConfig(parsed, environment);
          return (
            dependencies.createProvider?.(config) ??
            createGeminiProvider({ apiKey: config.apiKey, model: config.model })
          );
        })();
    const workspaceRoot = resolve(cwd, parsed.workspace);
    const sessionDirectory = parsed.sessionDir
      ? resolve(cwd, parsed.sessionDir)
      : undefined;
    const relativeStateDirectory = sessionDirectory
      ? relative(workspaceRoot, sessionDirectory)
      : undefined;
    const stateExclusions =
      relativeStateDirectory &&
      relativeStateDirectory !== "" &&
      !relativeStateDirectory.startsWith("..") &&
      !isAbsolute(relativeStateDirectory)
        ? [relativeStateDirectory, `${relativeStateDirectory}/**`]
        : [];
    const openedWorkspace = dependencies.openWorkspace
      ? await dependencies.openWorkspace(workspaceRoot, stateExclusions)
      : await openLocalWorkspace({
          root: workspaceRoot,
          exclude: stateExclusions,
        }).then((adapter) => ({
          adapter,
          workspaceId: adapter.workspaceId,
        }));
    const store = sessionDirectory
      ? await (dependencies.openSessionStore?.(sessionDirectory) ??
          openLocalSessionStore({ directory: sessionDirectory }))
      : undefined;
    const executor = parsed.validate
      ? await (dependencies.openExecutor?.({
          root: workspaceRoot,
          workspaceId: openedWorkspace.workspaceId,
        }) ??
          openLocalExecutor({
            root: workspaceRoot,
            workspaceId: openedWorkspace.workspaceId,
          }))
      : undefined;
    const assistant = createAssistant({
      provider,
      workspace: openedWorkspace.adapter,
      ...(store === undefined ? {} : { store }),
      ...(executor === undefined ? {} : { executor }),
      ownership: {
        provider: "owned",
        workspace: "owned",
        ...(store === undefined ? {} : { store: "owned" }),
        ...(executor === undefined ? {} : { executor: "owned" }),
      },
    });
    try {
      const session = await assistant.createSession({
        workspaceId: openedWorkspace.workspaceId,
      });
      let recovery: ChangeRecoveryReference | undefined;
      if (parsed.recover) {
        if (!openedWorkspace.adapter.reconcileChanges)
          throw new SdkError(
            "UNSUPPORTED_CAPABILITY",
            "Workspace recovery is not supported.",
          );
        const reconciled = await openedWorkspace.adapter.reconcileChanges();
        recovery = reconciled.recoveries.find(
          (candidate) =>
            candidate.id === parsed.recover ||
            candidate.digest === parsed.recover,
        );
        if (!recovery)
          throw new SdkError(
            "RECOVERY_CONFLICT",
            "The requested recovery was not found or no longer needs recovery.",
          );
      }
      const run = session.start({
        input:
          parsed.prompt?.trim() ||
          `Recover interrupted change ${parsed.recover}`,
        ...(recovery
          ? { recovery: { reference: recovery } }
          : {
              context: {},
              ...(parsed.preview || parsed.apply
                ? {
                    editing: {
                      mode: parsed.apply
                        ? ("apply" as const)
                        : ("preview" as const),
                    },
                  }
                : {}),
              ...(parsed.validate ? { execution: {} } : {}),
            }),
        ...(dependencies.signal === undefined
          ? {}
          : { signal: dependencies.signal }),
      });
      const events = (async () => {
        for await (const event of run.events) {
          renderEvent(event, json, stdout);
          if (event.type === "approval.requested") {
            await run.respondToApproval(event.payload.id, {
              decision: parsed.approve ? "approve_once" : "deny",
              ...(!parsed.approve
                ? { reason: "No explicit CLI approval was provided." }
                : {}),
            });
          }
        }
      })();
      const result = await run.result;
      await events;
      renderResult(result, json, stdout, stderr);
      await session.close();
      return exitForResult(result);
    } finally {
      await assistant.dispose();
    }
  } catch (error) {
    return renderTopLevelError(error, json, stderr);
  }
}
