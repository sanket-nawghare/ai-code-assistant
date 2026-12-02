import assert from "node:assert/strict";
import test from "node:test";

import {
  CONVERSATION_MAX_CHARACTERS,
  CONVERSATION_MAX_MESSAGES,
  createAssistant,
  DeterministicFakeProvider,
  SdkError,
} from "../dist/index.js";

function workspace(overrides = {}) {
  return {
    kind: "fake-workspace",
    async capabilities() {
      return { contractVersion: 1, read: true, write: false };
    },
    ...overrides,
  };
}

test("deterministic fake provider supports success and failure fixtures", async () => {
  const success = new DeterministicFakeProvider({
    type: "success",
    chunks: ["hello", " world"],
    usage: { inputTokens: 2, outputTokens: 2, totalTokens: 4 },
  });
  const assistant = createAssistant({
    provider: success,
    workspace: workspace(),
  });
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const result = await session.start({ input: "hello" }).result;

  assert.equal(result.summary, "hello world");
  assert.deepEqual(result.usage, {
    inputTokens: 2,
    outputTokens: 2,
    totalTokens: 4,
  });
  assert.equal(success.requests.length, 1);
  await assistant.dispose();

  const failure = new DeterministicFakeProvider({
    type: "failure",
    error: {
      code: "PROVIDER_TIMEOUT",
      message: "Synthetic timeout.",
      retryable: true,
    },
  });
  const failedAssistant = createAssistant({
    provider: failure,
    workspace: workspace(),
  });
  const failedSession = await failedAssistant.createSession({
    workspaceId: "workspace",
  });
  const failed = await failedSession.start({ input: "hello" }).result;
  assert.equal(failed.status, "failed");
  assert.equal(failed.error?.code, "PROVIDER_TIMEOUT");
  await failedAssistant.dispose();
});

test("supplies bounded conversation history with the current request", async () => {
  const provider = new DeterministicFakeProvider({
    type: "success",
    chunks: ["follow-up answer"],
  });
  const assistant = createAssistant({ provider, workspace: workspace() });
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const result = await session.start({
    input: "Now make that change.",
    conversation: [
      { role: "user", content: "Explain src/value.ts." },
      { role: "assistant", content: "It exports the current value." },
    ],
  }).result;

  assert.equal(result.status, "completed");
  assert.match(provider.requests[0].input, /Explain src\/value\.ts/);
  assert.match(provider.requests[0].input, /It exports the current value/);
  assert.match(provider.requests[0].input, /Now make that change/);
  assert.throws(
    () =>
      session.start({
        input: "too many",
        conversation: Array.from(
          { length: CONVERSATION_MAX_MESSAGES + 1 },
          () => ({ role: "user", content: "message" }),
        ),
      }),
    (error) => error instanceof SdkError && error.code === "INVALID_INPUT",
  );
  assert.throws(
    () =>
      session.start({
        input: "too large",
        conversation: [
          {
            role: "user",
            content: "x".repeat(CONVERSATION_MAX_CHARACTERS + 1),
          },
        ],
      }),
    (error) => error instanceof SdkError && error.code === "INVALID_INPUT",
  );
  await assistant.dispose();
});

test("cancellation is bounded even when a provider ignores abort", async () => {
  const provider = {
    kind: "ignores-abort",
    async capabilities() {
      return { contractVersion: 1, streaming: true };
    },
    async *stream() {
      await new Promise(() => {});
      yield { type: "completed" };
    },
  };
  const assistant = createAssistant({
    provider,
    workspace: workspace(),
    limits: { cancellationGraceMs: 10 },
  });
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const run = session.start({ input: "hello" });

  await run.cancel("test cancellation");
  assert.equal((await run.result).status, "cancelled");
  await assistant.dispose();
});

test("elapsed and token budgets fail with structured resource errors", async () => {
  const slow = new DeterministicFakeProvider({
    type: "slow",
    chunks: ["late"],
    delayMs: 50,
  });
  const elapsedAssistant = createAssistant({
    provider: slow,
    workspace: workspace(),
    limits: { elapsedMs: 5 },
  });
  const elapsedSession = await elapsedAssistant.createSession({
    workspaceId: "workspace",
  });
  const elapsed = await elapsedSession.start({ input: "hello" }).result;
  assert.equal(elapsed.error?.code, "RESOURCE_LIMIT_EXCEEDED");
  await elapsedAssistant.dispose();

  const expensive = new DeterministicFakeProvider({
    type: "success",
    chunks: ["answer"],
    usage: { inputTokens: 2, outputTokens: 10, totalTokens: 12 },
  });
  const tokenAssistant = createAssistant({
    provider: expensive,
    workspace: workspace(),
    limits: { outputTokens: 5 },
  });
  const tokenSession = await tokenAssistant.createSession({
    workspaceId: "workspace",
  });
  const tokenResult = await tokenSession.start({ input: "hello" }).result;
  assert.equal(tokenResult.error?.code, "RESOURCE_LIMIT_EXCEEDED");
  assert.throws(
    () =>
      tokenSession.start({
        input: "broader limit",
        limits: { outputTokens: 6 },
      }),
    (error) => error instanceof SdkError && error.code === "INVALID_INPUT",
  );
  await tokenAssistant.dispose();

  const thinking = new DeterministicFakeProvider({
    type: "success",
    chunks: ["answer"],
    usage: {
      inputTokens: 2,
      outputTokens: 3,
      thoughtTokens: 4,
      totalTokens: 9,
    },
  });
  const thinkingAssistant = createAssistant({
    provider: thinking,
    workspace: workspace(),
    limits: { outputTokens: 6 },
  });
  const thinkingSession = await thinkingAssistant.createSession({
    workspaceId: "workspace",
  });
  const thinkingResult = await thinkingSession.start({ input: "hello" }).result;
  assert.equal(thinkingResult.error?.code, "RESOURCE_LIMIT_EXCEEDED");
  await thinkingAssistant.dispose();
});

test("borrowed adapters survive disposal and owned adapters dispose once", async () => {
  const borrowedProvider = new DeterministicFakeProvider({
    type: "success",
    chunks: [],
  });
  let borrowedWorkspaceDisposals = 0;
  const borrowedWorkspace = workspace({
    async dispose() {
      borrowedWorkspaceDisposals += 1;
    },
  });
  const borrowed = createAssistant({
    provider: borrowedProvider,
    workspace: borrowedWorkspace,
  });
  await borrowed.dispose();
  assert.equal(borrowedProvider.disposeCount, 0);
  assert.equal(borrowedWorkspaceDisposals, 0);

  const order = [];
  const ownedProvider = new DeterministicFakeProvider({
    type: "success",
    chunks: [],
  });
  ownedProvider.dispose = async () => {
    ownedProvider.disposeCount += 1;
    order.push("provider");
  };
  const ownedWorkspace = workspace({
    async dispose() {
      order.push("workspace");
      throw new Error("synthetic cleanup failure");
    },
  });
  const owned = createAssistant({
    provider: ownedProvider,
    workspace: ownedWorkspace,
    ownership: { provider: "owned", workspace: "owned" },
  });

  await assert.rejects(
    owned.dispose(),
    (error) => error instanceof SdkError && error.code === "ADAPTER_FAILURE",
  );
  await assert.rejects(owned.dispose());
  assert.deepEqual(order, ["workspace", "provider"]);
  assert.equal(ownedProvider.disposeCount, 1);
});
