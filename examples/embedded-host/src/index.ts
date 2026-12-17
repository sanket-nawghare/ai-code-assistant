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

const editorResource = {
  schemaVersion: 1 as const,
  workspaceId: "editor-memory-workspace",
  path: "src/value.ts",
};
const editorOriginal = "export const value = 1;\n";
const editorVersion = {
  schemaVersion: 1 as const,
  algorithm: "sha256" as const,
  value: "editor-document-version-7",
  byteLength: editorOriginal.length,
  modifiedAt: "2026-11-30T00:00:00.000Z",
};
const editorSavedVersion = {
  ...editorVersion,
  value: "saved-document-version-6",
};

function editorProvider(): ProviderAdapter {
  let calls = 0;
  return {
    kind: "editor-simulated-provider",
    async capabilities() {
      return { contractVersion: 1, streaming: true, toolCalls: true };
    },
    async *stream() {
      calls += 1;
      if (calls === 1) {
        yield {
          type: "tool.call",
          id: "editor-change-1",
          name: "change_propose",
          arguments: {
            rationale: "Increment the exported value",
            operations: [
              {
                kind: "update",
                path: editorResource.path,
                content: "export const value = 2;\n",
              },
            ],
          },
        };
      } else {
        yield { type: "text.delta", text: "The editor preview is ready." };
      }
      yield { type: "completed" };
    },
  };
}

function editorWorkspace(): WorkspaceAdapter {
  return {
    kind: "editor-memory-workspace",
    async capabilities() {
      return {
        contractVersion: 1,
        read: true,
        write: false,
        list: true,
        search: true,
        versions: true,
      };
    },
    async list() {
      return {
        schemaVersion: 1,
        entries: [{ resource: editorResource, kind: "file", eligible: true }],
        truncated: false,
      };
    },
    async search() {
      return { schemaVersion: 1, matches: [], skipped: [], truncated: false };
    },
    async read() {
      return {
        schemaVersion: 1,
        resource: editorResource,
        version: editorVersion,
        startLine: 1,
        endLine: 1,
        totalLines: 1,
        lines: [editorOriginal.trimEnd()],
      };
    },
    async inspectChange() {
      return {
        schemaVersion: 1,
        resource: editorResource,
        exists: true,
        version: editorVersion,
        content: editorOriginal,
      };
    },
  };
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

export async function runEditorSnapshotExample(
  decideApproval: (
    request: ApprovalRequest,
  ) => Promise<ApprovalDecision> = approveOnce,
): Promise<EmbeddedHostOutcome> {
  const assistant = createAssistant({
    provider: editorProvider(),
    workspace: editorWorkspace(),
  });
  const events: RunEvent[] = [];
  const approvalRequestIds: string[] = [];
  try {
    const session = await assistant.createSession({
      workspaceId: editorResource.workspaceId,
    });
    const run = session.start({
      input: "Increment the open document value.",
      context: {
        hints: [
          {
            resource: editorResource,
            origin: "open-document",
            snapshot: {
              text: editorOriginal,
              version: editorVersion.value,
              baseVersion: editorSavedVersion,
            },
          },
        ],
      },
      editing: { mode: "preview" },
    });
    const consumeEvents = (async () => {
      for await (const event of run.events) {
        events.push(event);
        if (event.type === "approval.requested") {
          approvalRequestIds.push(event.payload.id);
          await run.respondToApproval(
            event.payload.id,
            await decideApproval(event.payload),
          );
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
