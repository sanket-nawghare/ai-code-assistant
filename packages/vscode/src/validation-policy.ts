import { SdkError, type ExecutorAdapter } from "@ai-code-assistant/core";
import { openLocalExecutor } from "@ai-code-assistant/executor-local";
import type { EditorBufferSnapshot } from "./editor-workspace.js";

export interface ValidationPolicyResult {
  readonly allowed: boolean;
  readonly basis: "saved-files";
  readonly dirtyPaths: readonly string[];
  readonly disclosure: string;
}

export function assessValidationPolicy(
  buffers: readonly EditorBufferSnapshot[],
): ValidationPolicyResult {
  const dirtyPaths = buffers
    .filter((buffer) => buffer.dirty)
    .map((buffer) => buffer.path)
    .sort();
  return {
    allowed: dirtyPaths.length === 0,
    basis: "saved-files",
    dirtyPaths,
    disclosure:
      dirtyPaths.length === 0
        ? "Validation runs against saved files on disk in an isolated overlay."
        : "Validation is disabled because unsaved buffers are not materialized into the command sandbox.",
  };
}

export async function openSavedFileExecutor(input: {
  root: string;
  workspaceId: string;
  buffers: readonly EditorBufferSnapshot[];
}): Promise<{ executor: ExecutorAdapter; policy: ValidationPolicyResult }> {
  const policy = assessValidationPolicy(input.buffers);
  if (!policy.allowed) {
    throw new SdkError("COMMAND_POLICY_DENIED", policy.disclosure, {
      details: { dirtyPaths: policy.dirtyPaths.join(",") },
      userAction:
        "Save or close all modified workspace documents, then validate again.",
    });
  }
  return {
    executor: await openLocalExecutor({
      root: input.root,
      workspaceId: input.workspaceId,
    }),
    policy,
  };
}
