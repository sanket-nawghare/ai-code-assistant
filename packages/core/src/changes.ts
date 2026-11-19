import { SdkError } from "./errors.js";
import type {
  ChangeOperation,
  ChangeProposal,
  CreateChangeProposalInput,
} from "./types.js";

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
