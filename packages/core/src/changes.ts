import { SdkError } from "./errors.js";
import type {
  ChangeOperation,
  ChangeProposal,
  CreateChangeProposalInput,
  ValidateChangeOperationsInput,
  ValidatedChangeOperations,
  ProviderToolDefinition,
} from "./types.js";

export const CHANGE_PROPOSAL_TOOL: ProviderToolDefinition = Object.freeze({
  type: "function",
  name: "change_propose",
  description:
    "Propose bounded create, update, or delete operations for explicit host review. For an update, content is the complete replacement file, not a patch or excerpt: read every line of the current file first, preserve all unrelated content exactly, and include it in content.",
  parameters: {
    type: "object",
    properties: {
      rationale: { type: "string", minLength: 1 },
      operations: {
        type: "array",
        minItems: 1,
        maxItems: 20,
        items: {
          type: "object",
          properties: {
            kind: {
              type: "string",
              enum: ["create", "update", "delete"],
              description:
                "Use update for an existing file, create for a new file, or delete to remove a file.",
            },
            path: {
              type: "string",
              minLength: 1,
              description: "Workspace-relative file path.",
            },
            content: {
              type: "string",
              description:
                "Required for create and update. For update, the COMPLETE desired file contents including every unchanged line; never provide only the changed snippet, a diff, or an ellipsis. Omit for delete.",
            },
          },
          required: ["kind", "path"],
          additionalProperties: false,
        },
      },
    },
    required: ["rationale", "operations"],
    additionalProperties: false,
  },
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

function lines(value: string): string[] {
  const result = value.split(/\r\n|\n|\r/);
  if (result.at(-1) === "") result.pop();
  return result;
}

function normalizedForBase(base: string, proposed: string): string {
  const withoutCrLf = base.replaceAll("\r\n", "");
  const hasCrLf = base.includes("\r\n");
  const hasBareLf = withoutCrLf.includes("\n");
  const hasBareCr = withoutCrLf.includes("\r");
  if (hasCrLf && !hasBareLf && !hasBareCr)
    return proposed
      .replaceAll("\r\n", "\n")
      .replaceAll("\r", "\n")
      .replaceAll("\n", "\r\n");
  if (!hasCrLf && hasBareLf && !hasBareCr)
    return proposed.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  return proposed;
}

export function generateUnifiedDiff(
  path: string,
  before: string | null,
  after: string | null,
): string {
  const oldLines = lines(before ?? "");
  const newLines = lines(after ?? "");
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  )
    prefix += 1;
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - suffix - 1] ===
      newLines[newLines.length - suffix - 1]
  )
    suffix += 1;
  const contextStart = Math.max(0, prefix - 3);
  const oldEnd = Math.min(oldLines.length, oldLines.length - suffix + 3);
  const newEnd = Math.min(newLines.length, newLines.length - suffix + 3);
  const oldCount = oldEnd - contextStart;
  const newCount = newEnd - contextStart;
  const body: string[] = [];
  for (let index = contextStart; index < prefix; index += 1)
    body.push(` ${oldLines[index] ?? ""}`);
  for (let index = prefix; index < oldLines.length - suffix; index += 1)
    body.push(`-${oldLines[index] ?? ""}`);
  for (let index = prefix; index < newLines.length - suffix; index += 1)
    body.push(`+${newLines[index] ?? ""}`);
  for (let index = oldLines.length - suffix; index < oldEnd; index += 1)
    body.push(` ${oldLines[index] ?? ""}`);
  const oldName = before === null ? "/dev/null" : `a/${path}`;
  const newName = after === null ? "/dev/null" : `b/${path}`;
  return [
    `--- ${oldName}`,
    `+++ ${newName}`,
    `@@ -${contextStart + 1},${oldCount} +${contextStart + 1},${newCount} @@`,
    ...body,
    "",
  ].join("\n");
}

export async function buildChangeProposal(
  validated: ValidatedChangeOperations,
): Promise<ChangeProposal> {
  const operations = validated.operations.map((operation): ChangeOperation => {
    if (operation.kind !== "update") return operation;
    const base = validated.baseContents[operation.resource.path];
    if (base === undefined)
      throw new SdkError(
        "CHANGE_INVALID",
        "Update operation is missing base content.",
      );
    return {
      ...operation,
      content: normalizedForBase(base, operation.content),
    };
  });
  const diffs = operations.map((operation) => {
    const base = validated.baseContents[operation.resource.path] ?? null;
    return {
      resource: operation.resource,
      unified: generateUnifiedDiff(
        operation.resource.path,
        operation.kind === "create" ? null : base,
        operation.kind === "delete" ? null : operation.content,
      ),
    };
  });
  return createChangeProposal({
    workspaceId: validated.workspaceId,
    rationale: validated.rationale,
    operations,
    diffs,
  });
}

const DEFAULT_MAX_OPERATIONS = 20;
const DEFAULT_MAX_CONTENT_BYTES = 1_048_576;

function boundedLimit(
  value: number | undefined,
  fallback: number,
  name: string,
): number {
  const resolved = value ?? fallback;
  if (!Number.isSafeInteger(resolved) || resolved < 1 || resolved > fallback)
    throw new SdkError(
      "INVALID_INPUT",
      `${name} is outside the supported range.`,
    );
  return resolved;
}

export async function validateChangeOperations(
  input: ValidateChangeOperationsInput,
): Promise<ValidatedChangeOperations> {
  const maxOperations = boundedLimit(
    input.maxOperations,
    DEFAULT_MAX_OPERATIONS,
    "maxOperations",
  );
  const maxContentBytes = boundedLimit(
    input.maxContentBytes,
    DEFAULT_MAX_CONTENT_BYTES,
    "maxContentBytes",
  );
  if (
    !input.workspaceId?.trim() ||
    !input.proposal?.rationale?.trim() ||
    !Array.isArray(input.proposal.operations) ||
    input.proposal.operations.length < 1 ||
    input.proposal.operations.length > maxOperations ||
    !input.workspace.inspectChange
  ) {
    throw new SdkError(
      input.workspace.inspectChange
        ? "CHANGE_INVALID"
        : "UNSUPPORTED_CAPABILITY",
      "Model change proposal cannot be validated.",
    );
  }

  const operations: ChangeOperation[] = [];
  const baseContents: Record<string, string> = {};
  const paths = new Set<string>();
  let contentBytes = 0;
  for (const candidate of input.proposal.operations) {
    if (
      typeof candidate !== "object" ||
      candidate === null ||
      !["create", "update", "delete"].includes(candidate.kind) ||
      typeof candidate.path !== "string" ||
      candidate.path.trim().length === 0 ||
      ((candidate.kind === "create" || candidate.kind === "update") &&
        typeof candidate.content !== "string") ||
      (candidate.kind === "delete" && candidate.content !== undefined) ||
      Object.keys(candidate).some(
        (key) => !["kind", "path", "content"].includes(key),
      )
    ) {
      throw new SdkError(
        "CHANGE_INVALID",
        "Model change operation is malformed.",
      );
    }
    if (paths.has(candidate.path))
      throw new SdkError(
        "CHANGE_INVALID",
        "Model change paths must be unique.",
      );
    paths.add(candidate.path);
    if (candidate.content !== undefined) {
      contentBytes += new TextEncoder().encode(candidate.content).byteLength;
      if (contentBytes > maxContentBytes)
        throw new SdkError(
          "CONTEXT_LIMIT_EXCEEDED",
          "Proposed change content exceeds the configured byte limit.",
        );
    }
    const resource = {
      schemaVersion: 1 as const,
      workspaceId: input.workspaceId,
      path: candidate.path,
    };
    const inspected = await input.workspace.inspectChange({ resource });
    if (candidate.kind === "create") {
      if (inspected.exists)
        throw new SdkError("CHANGE_CONFLICT", "Create target already exists.", {
          details: { path: candidate.path },
        });
      operations.push({
        schemaVersion: 1,
        kind: "create",
        resource: inspected.resource,
        content: candidate.content ?? "",
      });
    } else {
      if (
        !inspected.exists ||
        !inspected.version ||
        inspected.content === undefined
      )
        throw new SdkError("CHANGE_CONFLICT", "Change target does not exist.", {
          details: { path: candidate.path },
        });
      baseContents[candidate.path] = inspected.content;
      operations.push(
        candidate.kind === "update"
          ? {
              schemaVersion: 1,
              kind: "update",
              resource: inspected.resource,
              baseVersion: inspected.version,
              content: candidate.content ?? "",
            }
          : {
              schemaVersion: 1,
              kind: "delete",
              resource: inspected.resource,
              baseVersion: inspected.version,
            },
      );
    }
  }
  return Object.freeze({
    schemaVersion: 1,
    workspaceId: input.workspaceId,
    rationale: input.proposal.rationale,
    operations: Object.freeze(operations),
    baseContents: Object.freeze(baseContents),
  });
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

function validateOperation(
  operation: ChangeOperation,
  workspaceId: string,
): void {
  if (
    operation.schemaVersion !== 1 ||
    !["create", "update", "delete"].includes(operation.kind) ||
    operation.resource.schemaVersion !== 1 ||
    operation.resource.workspaceId !== workspaceId ||
    operation.resource.path.length === 0 ||
    ((operation.kind === "create" || operation.kind === "update") &&
      typeof operation.content !== "string") ||
    ((operation.kind === "update" || operation.kind === "delete") &&
      (operation.baseVersion.schemaVersion !== 1 ||
        operation.baseVersion.algorithm !== "sha256" ||
        operation.baseVersion.value.length === 0))
  ) {
    throw new SdkError("CHANGE_INVALID", "Change operation is malformed.");
  }
}

export async function createChangeProposal(
  input: CreateChangeProposalInput,
): Promise<ChangeProposal> {
  if (
    !input.workspaceId?.trim() ||
    !input.rationale?.trim() ||
    input.operations.length === 0 ||
    input.diffs.length !== input.operations.length
  ) {
    throw new SdkError("CHANGE_INVALID", "Change proposal is malformed.");
  }
  const paths = new Set<string>();
  for (const operation of input.operations) {
    validateOperation(operation, input.workspaceId);
    if (paths.has(operation.resource.path))
      throw new SdkError(
        "CHANGE_INVALID",
        "A change proposal may contain only one operation per path.",
      );
    paths.add(operation.resource.path);
  }
  for (let index = 0; index < input.diffs.length; index += 1) {
    const diff = input.diffs[index];
    const operation = input.operations[index];
    if (
      !diff ||
      !operation ||
      diff.resource.workspaceId !== input.workspaceId ||
      diff.resource.path !== operation.resource.path ||
      typeof diff.unified !== "string"
    ) {
      throw new SdkError(
        "CHANGE_INVALID",
        "Change diff does not match its operation.",
      );
    }
  }
  const operations = structuredClone(input.operations);
  const diffs = structuredClone(input.diffs);
  const digest = await sha256(
    canonicalize({
      schemaVersion: 1,
      workspaceId: input.workspaceId,
      rationale: input.rationale,
      operations,
      diffs,
    }),
  );
  return Object.freeze({
    schemaVersion: 1,
    id: globalThis.crypto.randomUUID(),
    workspaceId: input.workspaceId,
    rationale: input.rationale,
    operations: Object.freeze(operations),
    affectedPaths: Object.freeze([...paths].sort()),
    diffs: Object.freeze(diffs),
    digest,
    createdAt: new Date().toISOString(),
  });
}
