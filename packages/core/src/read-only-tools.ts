import { SdkError } from "./errors.js";
import type {
  JsonValue,
  ProviderToolDefinition,
  WorkspaceAdapter,
  WorkspaceCapabilities,
} from "./types.js";

export const READ_ONLY_WORKSPACE_TOOLS: readonly ProviderToolDefinition[] = [
  {
    type: "function",
    name: "workspace_list",
    description:
      "List policy-eligible entries beneath a workspace-relative directory. Use workspace_read, not workspace_list, for a file path.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Optional workspace-relative directory path.",
        },
        maxEntries: { type: "integer", minimum: 1, maximum: 2_000 },
      },
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "workspace_search",
    description: "Search policy-eligible workspace text for a literal query.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1 },
        path: {
          type: "string",
          description: "Optional workspace-relative directory path.",
        },
        caseSensitive: { type: "boolean" },
        maxResults: { type: "integer", minimum: 1, maximum: 100 },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "workspace_read",
    description:
      "Read at most 200 lines from a policy-eligible workspace file.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", minLength: 1 },
        startLine: { type: "integer", minimum: 1 },
        endLine: { type: "integer", minimum: 1 },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
];

export interface WorkspaceToolExecution {
  output: string;
  bytesRead: number;
}

function invalid(message: string): never {
  throw new SdkError("TOOL_INVALID_REQUEST", message);
}

function exactKeys(
  value: Readonly<Record<string, JsonValue>>,
  allowed: readonly string[],
): void {
  const unexpected = Object.keys(value).find((key) => !allowed.includes(key));
  if (unexpected) invalid(`Tool argument ${unexpected} is not allowed.`);
}

function optionalString(
  value: JsonValue | undefined,
  name: string,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string")
    invalid(`Tool argument ${name} must be a string.`);
  return value;
}

function requiredString(value: JsonValue | undefined, name: string): string {
  const result = optionalString(value, name);
  if (result === undefined || result.trim().length === 0)
    invalid(`Tool argument ${name} is required.`);
  return result;
}

function optionalBoolean(
  value: JsonValue | undefined,
  name: string,
): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean")
    invalid(`Tool argument ${name} must be a boolean.`);
  return value;
}

function optionalInteger(
  value: JsonValue | undefined,
  name: string,
  maximum?: number,
): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || (value as number) < 1)
    invalid(`Tool argument ${name} must be a positive integer.`);
  const result = value as number;
  if (maximum !== undefined && result > maximum)
    invalid(`Tool argument ${name} must not exceed ${maximum}.`);
  return result;
}

function requireCapability(
  available: boolean | undefined,
  method: unknown,
  name: string,
): void {
  if (!available || typeof method !== "function") {
    throw new SdkError(
      "TOOL_NOT_ALLOWED",
      `Workspace capability ${name} is not available.`,
    );
  }
}

function directoryToolError(
  name: string,
  error: unknown,
): WorkspaceToolExecution | undefined {
  if (
    (name !== "workspace_list" && name !== "workspace_search") ||
    !(error instanceof SdkError) ||
    error.code !== "WORKSPACE_UNSUPPORTED_FILE"
  )
    return undefined;
  const output = JSON.stringify({
    error: {
      code: error.code,
      message: error.message,
      userAction: `${name} requires a directory path. Use workspace_read to access a file path.`,
    },
  });
  return {
    output,
    bytesRead: new TextEncoder().encode(output).byteLength,
  };
}

export function canonicalToolCall(
  name: string,
  args: Readonly<Record<string, JsonValue>>,
): string {
  const sorted = Object.fromEntries(
    Object.entries(args).sort(([left], [right]) => left.localeCompare(right)),
  );
  return `${name}:${JSON.stringify(sorted)}`;
}

export async function executeReadOnlyWorkspaceTool(options: {
  name: string;
  arguments: Readonly<Record<string, JsonValue>>;
  workspace: WorkspaceAdapter;
  workspaceId: string;
  capabilities: WorkspaceCapabilities;
}): Promise<WorkspaceToolExecution> {
  const {
    name,
    arguments: args,
    workspace,
    workspaceId,
    capabilities,
  } = options;
  let result: unknown;
  if (name === "workspace_list") {
    requireCapability(capabilities.list, workspace.list, "list");
    exactKeys(args, ["path", "maxEntries"]);
    try {
      result = await workspace.list?.({
        ...(args.path === undefined
          ? {}
          : { path: optionalString(args.path, "path") as string }),
        ...(args.maxEntries === undefined
          ? {}
          : {
              maxEntries: optionalInteger(
                args.maxEntries,
                "maxEntries",
                2_000,
              ) as number,
            }),
      });
    } catch (error) {
      const recovery = directoryToolError(name, error);
      if (recovery) return recovery;
      throw error;
    }
  } else if (name === "workspace_search") {
    requireCapability(capabilities.search, workspace.search, "search");
    exactKeys(args, ["query", "path", "caseSensitive", "maxResults"]);
    try {
      result = await workspace.search?.({
        query: requiredString(args.query, "query"),
        ...(args.path === undefined
          ? {}
          : { path: optionalString(args.path, "path") as string }),
        ...(args.caseSensitive === undefined
          ? {}
          : {
              caseSensitive: optionalBoolean(
                args.caseSensitive,
                "caseSensitive",
              ) as boolean,
            }),
        ...(args.maxResults === undefined
          ? {}
          : {
              maxResults: optionalInteger(
                args.maxResults,
                "maxResults",
                100,
              ) as number,
            }),
      });
    } catch (error) {
      const recovery = directoryToolError(name, error);
      if (recovery) return recovery;
      throw error;
    }
  } else if (name === "workspace_read") {
    requireCapability(capabilities.read, workspace.read, "read");
    exactKeys(args, ["path", "startLine", "endLine"]);
    const startLine = optionalInteger(args.startLine, "startLine") ?? 1;
    const endLine = optionalInteger(args.endLine, "endLine") ?? startLine + 199;
    if (endLine < startLine || endLine - startLine + 1 > 200)
      invalid("Tool read range must contain between 1 and 200 lines.");
    result = await workspace.read?.({
      resource: {
        schemaVersion: 1,
        workspaceId,
        path: requiredString(args.path, "path"),
      },
      startLine,
      endLine,
    });
  } else {
    throw new SdkError(
      "TOOL_NOT_ALLOWED",
      `Tool ${name} is not part of the read-only workspace tool set.`,
    );
  }

  const output = JSON.stringify(result);
  return { output, bytesRead: new TextEncoder().encode(output).byteLength };
}
