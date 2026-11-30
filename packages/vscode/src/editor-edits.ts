import type { ChangeProposal, WorkspaceAdapter } from "@ai-code-assistant/core";

export interface NativeDiffHost {
  openDiff(input: {
    path: string;
    title: string;
    before: string;
    after: string;
  }): Promise<void>;
}

export async function showProposalDiffs(
  workspace: WorkspaceAdapter,
  proposal: ChangeProposal,
  host: NativeDiffHost,
): Promise<void> {
  if (!workspace.inspectChange)
    throw new Error("Workspace change inspection is unavailable.");
  for (const operation of proposal.operations) {
    const inspected = await workspace.inspectChange({
      resource: operation.resource,
    });
    await host.openDiff({
      path: operation.resource.path,
      title: `${operation.kind}: ${operation.resource.path}`,
      before: inspected.content ?? "",
      after: operation.kind === "delete" ? "" : operation.content,
    });
  }
}
