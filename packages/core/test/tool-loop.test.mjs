import assert from "node:assert/strict";
import test from "node:test";

import { createAssistant, SdkError } from "../dist/index.js";

function repositoryWorkspace() {
  const text =
    "export function authenticate(token) {\n  return token === 'ok';\n}";
  const resource = {
    schemaVersion: 1,
    workspaceId: "repository",
    path: "src/auth.ts",
  };
  return {
    kind: "repository-fixture",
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
    async list(request = {}) {
      if (request.path === "src/auth.ts")
        throw new SdkError(
          "WORKSPACE_UNSUPPORTED_FILE",
          "Workspace listing path must be a directory.",
        );
      return {
        schemaVersion: 1,
        entries: [
          { resource, kind: "file", eligible: true, byteLength: text.length },
        ],
        truncated: false,
      };
    },
    async search({ query }) {
      const line = text
        .split("\n")
        .findIndex((value) =>
          value.toLowerCase().includes(query.toLowerCase()),
        );
      return {
        schemaVersion: 1,
        matches:
          line < 0
            ? []
            : [
                {
                  resource,
                  line: line + 1,
                  column: 1,
                  preview: text.split("\n")[line],
                },
              ],
        skipped: [],
        truncated: false,
      };
    },
    async read({ resource: requested, startLine = 1, endLine = 200 }) {
      const lines = text.split("\n");
      const last = Math.min(endLine, lines.length);
      return {
        schemaVersion: 1,
        resource: requested,
        version: {
          schemaVersion: 1,
          algorithm: "sha256",
          value: "fixture-version",
          byteLength: text.length,
          modifiedAt: "2026-01-01T00:00:00.000Z",
        },
        startLine,
        endLine: last,
        totalLines: lines.length,
        lines: lines.slice(startLine - 1, last),
      };
    },
  };
}

class ToolProvider {
  kind = "tool-provider";
  requests = [];

  async capabilities() {
    return { contractVersion: 1, streaming: true, toolCalls: true };
  }

  async *stream(request) {
    this.requests.push(request);
    if (this.requests.length === 1) {
      yield {
        type: "tool.call",
        id: "read-1",
        name: "workspace_read",
        arguments: { path: "src/auth.ts", startLine: 1, endLine: 3 },
      };
    } else {
      assert.match(request.input, /Read-only tool results/);
      assert.match(request.input, /authenticate/);
      yield { type: "text.delta", text: "Authentication compares the token." };
    }
    yield { type: "completed" };
  }
}

async function runWith(provider, limits) {
  const assistant = createAssistant({
    provider,
    workspace: repositoryWorkspace(),
    ...(limits === undefined ? {} : { limits }),
  });
  const session = await assistant.createSession({ workspaceId: "repository" });
  const result = await session.start({
    input: "How does authenticate work?",
    context: {},
  }).result;
  await assistant.dispose();
  return result;
}

test("runs a bounded read-only model/tool loop and returns grounded references", async () => {
  const provider = new ToolProvider();
  const assistant = createAssistant({
    provider,
    workspace: repositoryWorkspace(),
  });
  const session = await assistant.createSession({ workspaceId: "repository" });
  const run = session.start({
    input: "How does authenticate work?",
    context: {},
  });
  const events = [];
  const consuming = (async () => {
    for await (const event of run.events) events.push(event);
  })();
  const result = await run.result;
  await consuming;
  await assistant.dispose();
  assert.equal(result.status, "completed");
  assert.equal(result.summary, "Authentication compares the token.");
  assert.equal(provider.requests.length, 2);
  assert.deepEqual(
    provider.requests[0].tools.map((tool) => tool.name),
    ["workspace_list", "workspace_search", "workspace_read"],
  );
  assert.equal(result.references[0].resource.path, "src/auth.ts");
  assert.equal(result.references[0].status, "current");
  const disclosure = events.find(
    (event) => event.type === "provider.disclosed",
  );
  assert.equal(disclosure.payload.provider, "tool-provider");
  const context = events.find((event) => event.type === "context.selected");
  assert.equal(context.payload.references[0].resource.path, "src/auth.ts");
  assert.equal("lines" in context.payload.references[0], false);
  assert.doesNotMatch(JSON.stringify(context.payload), /token === 'ok'/);
});

test("uses prior user turns to select context for a vague follow-up", async () => {
  const provider = {
    kind: "conversation-context-provider",
    requests: [],
    async capabilities() {
      return { contractVersion: 1, streaming: true };
    },
    async *stream(request) {
      this.requests.push(request);
      yield { type: "text.delta", text: "Applied the requested follow-up." };
      yield { type: "completed" };
    },
  };
  const assistant = createAssistant({
    provider,
    workspace: repositoryWorkspace(),
  });
  const session = await assistant.createSession({ workspaceId: "repository" });
  const result = await session.start({
    input: "Do that.",
    conversation: [
      { role: "user", content: "Explain how authenticate checks the token." },
      { role: "assistant", content: "It compares the token with ok." },
    ],
    context: {},
  }).result;

  assert.equal(result.status, "completed");
  assert.equal(result.references[0].resource.path, "src/auth.ts");
  assert.match(provider.requests[0].input, /Earlier conversation/);
  assert.match(provider.requests[0].input, /Current user request: Do that\./);
  await assistant.dispose();
});

test("validates schemas and refuses tools outside the read-only set", async () => {
  for (const [toolCall, code] of [
    [
      {
        type: "tool.call",
        id: "bad",
        name: "workspace_read",
        arguments: { path: 7 },
      },
      "TOOL_INVALID_REQUEST",
    ],
    [
      {
        type: "tool.call",
        id: "write",
        name: "workspace_write",
        arguments: { path: "src/auth.ts" },
      },
      "TOOL_NOT_ALLOWED",
    ],
  ]) {
    const provider = {
      kind: "invalid-tool-provider",
      async capabilities() {
        return { contractVersion: 1, streaming: true, toolCalls: true };
      },
      async *stream() {
        yield toolCall;
        yield { type: "completed" };
      },
    };
    const result = await runWith(provider);
    assert.equal(result.error?.code, code);
  }
});

test("returns a recoverable result when a model lists a mentioned file", async () => {
  const provider = {
    kind: "file-list-recovery-provider",
    requests: [],
    async capabilities() {
      return { contractVersion: 1, streaming: true, toolCalls: true };
    },
    async *stream(request) {
      this.requests.push(request);
      if (this.requests.length === 1) {
        yield {
          type: "tool.call",
          id: "mistaken-list",
          name: "workspace_list",
          arguments: { path: "src/auth.ts" },
        };
      } else {
        assert.match(request.input, /workspace_list requires a directory path/);
        assert.match(request.input, /workspace_read/);
        yield { type: "text.delta", text: "Recovered after the tool error." };
      }
      yield { type: "completed" };
    },
  };

  const result = await runWith(provider);
  assert.equal(result.status, "completed");
  assert.equal(result.summary, "Recovered after the tool error.");
  assert.equal(provider.requests.length, 2);
});

test("stops repeated unproductive tool calls", async () => {
  const provider = {
    kind: "repeating-tool-provider",
    async capabilities() {
      return { contractVersion: 1, streaming: true, toolCalls: true };
    },
    async *stream() {
      yield {
        type: "tool.call",
        id: "repeat",
        name: "workspace_read",
        arguments: { path: "src/auth.ts", startLine: 1, endLine: 2 },
      };
      yield { type: "completed" };
    },
  };
  const result = await runWith(provider);
  assert.equal(result.error?.code, "TOOL_REPEATED_CALL");
});

test("fails closed at model, tool, and byte-read limits", async () => {
  const toolLimited = new ToolProvider();
  const toolResult = await runWith(toolLimited, { toolCalls: 0 });
  assert.equal(toolResult.error?.code, "RESOURCE_LIMIT_EXCEEDED");
  assert.equal(toolLimited.requests.length, 1);

  const modelLimited = new ToolProvider();
  const modelResult = await runWith(modelLimited, { modelCalls: 1 });
  assert.equal(modelResult.error?.code, "RESOURCE_LIMIT_EXCEEDED");
  assert.equal(modelLimited.requests.length, 1);

  const byteLimited = new ToolProvider();
  const byteResult = await runWith(byteLimited, { bytesRead: 1 });
  assert.equal(byteResult.error?.code, "RESOURCE_LIMIT_EXCEEDED");
  assert.equal(byteLimited.requests.length, 0);
});
