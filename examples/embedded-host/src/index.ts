import {
  createAssistant,
  type ApprovalDecision,
  type ApprovalRequest,
  type ProviderAdapter,
  type RunEvent,
  type RunResult,
  type WorkspaceAdapter,
} from "@ai-code-assistant/core";

export interface EmbeddedHostOptions {
  input?: string;
  decideApproval?: (request: ApprovalRequest) => Promise<ApprovalDecision>;
}

export interface EmbeddedHostOutcome {
  events: readonly RunEvent[];
  result: RunResult;
  approvalRequestIds: readonly string[];
}

function simulatedProvider(): ProviderAdapter {
  return {
    kind: "embedded-simulated-provider",
    async capabilities() {
      return { contractVersion: 1, streaming: true };
    },
    async *stream() {
      yield {
        type: "approval.required",
        operationId: "embedded-simulated-operation",
        kind: "command.execute",
        payload: {
          summary: "Run an embedded-host simulation",
          effect: { command: "simulated-check", sideEffects: "none" },
        },
        expiresInMs: 5_000,
      };
      yield { type: "text.delta", text: "Embedded run approved." };
      yield { type: "completed" };
    },
  };
}

function simulatedWorkspace(): WorkspaceAdapter {
  return {
    kind: "embedded-simulated-workspace",
    async capabilities() {
      return { contractVersion: 1, read: false, write: false };
    },
  };
}

async function approveOnce(): Promise<ApprovalDecision> {
  await Promise.resolve();
  return { decision: "approve_once" };
}

export async function runEmbeddedExample(
  options: EmbeddedHostOptions = {},
): Promise<EmbeddedHostOutcome> {
  const assistant = createAssistant({
    provider: simulatedProvider(),
    workspace: simulatedWorkspace(),
  });
  const events: RunEvent[] = [];
  const approvalRequestIds: string[] = [];
  try {
    const session = await assistant.createSession({
      workspaceId: "embedded-memory-workspace",
    });
    const run = session.start({
      input: options.input ?? "Run the simulation.",
    });
    const consumeEvents = (async () => {
      for await (const event of run.events) {
        events.push(event);
        if (event.type === "approval.requested") {
          approvalRequestIds.push(event.payload.id);
          const decision = await (options.decideApproval ?? approveOnce)(
            event.payload,
          );
          await run.respondToApproval(event.payload.id, decision);
        }
      }
    })();
    const result = await run.result;
    await consumeEvents;
    await session.close();
    return {
      events: Object.freeze([...events]),
      result,
      approvalRequestIds: Object.freeze([...approvalRequestIds]),
    };
  } finally {
    await assistant.dispose();
  }
}
