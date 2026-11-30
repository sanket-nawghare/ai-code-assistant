import type {
  ApprovalDecision,
  ApprovalRequest,
  ContextReference,
  RunEvent,
  RunHandle,
  RunResult,
} from "@ai-code-assistant/core";

export interface RunPresentationView {
  setStatus(
    status: "running" | "waiting" | "completed" | "failed" | "cancelled",
  ): void;
  append(text: string): void;
  progress(message: string): void;
  showReference(reference: ContextReference): void;
  showProposal?(
    proposal: Extract<
      RunEvent,
      { type: "patch.proposed" }
    >["payload"]["proposal"],
  ): Promise<void>;
  requestApproval(request: ApprovalRequest): Promise<ApprovalDecision>;
  showResult(result: RunResult): void;
}

function progressMessage(event: RunEvent): string | undefined {
  switch (event.type) {
    case "context.selected":
      return `Selected ${event.payload.references.length} source reference(s)`;
    case "patch.proposed":
      return `Proposed ${event.payload.proposal.operations.length} file operation(s)`;
    case "patch.applied":
      return `Applied ${event.payload.receipt.operations.length} file operation(s)`;
    case "command.proposed":
      return `Proposed validation: ${event.payload.preview.display}`;
    case "command.completed":
      return `Validation ${event.payload.receipt.status}`;
    case "output.truncated":
      return `Output truncated (${event.payload.omittedBytes} bytes omitted)`;
    default:
      return undefined;
  }
}

export async function presentRun(
  run: RunHandle,
  view: RunPresentationView,
): Promise<RunResult> {
  view.setStatus("running");
  const consume = (async () => {
    for await (const event of run.events) {
      if (event.type === "message.delta") view.append(event.payload.text);
      if (event.type === "command.output")
        view.append(event.payload.chunk.text);
      if (event.type === "context.selected") {
        for (const reference of event.payload.references)
          view.showReference(reference);
      }
      if (event.type === "patch.proposed")
        await view.showProposal?.(event.payload.proposal);
      const progress = progressMessage(event);
      if (progress) view.progress(progress);
      if (event.type === "approval.requested") {
        view.setStatus("waiting");
        const decision = await view.requestApproval(event.payload);
        await run.respondToApproval(event.payload.id, decision);
        view.setStatus("running");
      }
    }
  })();
  const result = await run.result;
  await consume;
  view.setStatus(
    result.status === "completed"
      ? "completed"
      : result.status === "cancelled"
        ? "cancelled"
        : "failed",
  );
  view.showResult(result);
  return result;
}
