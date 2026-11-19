import assert from "node:assert/strict";
import test from "node:test";

import { createAssistant, SdkError } from "../dist/index.js";

function adapters({ wait = false } = {}) {
  const calls = {
    providerCapabilities: 0,
    workspaceCapabilities: 0,
    stream: 0,
  };
  let release = () => {};
  const blocked = new Promise((resolve) => {
    release = resolve;
  });

  return {
    calls,
    release,
    provider: {
      kind: "fake-provider",
      async capabilities() {
        calls.providerCapabilities += 1;
        return { contractVersion: 1, streaming: true };
      },
      async *stream() {
        calls.stream += 1;
        if (wait) await blocked;
        yield { type: "text.delta", text: "done" };
        yield { type: "completed" };
      },
    },
    workspace: {
      kind: "fake-workspace",
      async capabilities() {
        calls.workspaceCapabilities += 1;
        return { contractVersion: 1, read: true, write: false };
      },
    },
  };
}

test("construction validates synchronously without touching adapters", async () => {
  const fixture = adapters();
  const assistant = createAssistant(fixture);

  assert.equal(fixture.calls.providerCapabilities, 0);
  assert.equal(fixture.calls.workspaceCapabilities, 0);
  assert.throws(
    () => createAssistant({ provider: {}, workspace: fixture.workspace }),
    (error) =>
      error instanceof SdkError && error.code === "INVALID_CONFIGURATION",
  );
  await assistant.dispose();
});

test("session permits one active run and releases its guard", async () => {
  const fixture = adapters({ wait: true });
  const assistant = createAssistant(fixture);
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const first = session.start({ input: "hello" });

  assert.equal(fixture.calls.stream, 0, "provider starts on a microtask");
  assert.throws(
    () => session.start({ input: "overlap" }),
    (error) => error instanceof SdkError && error.code === "RUN_ALREADY_ACTIVE",
  );

  fixture.release();
  assert.equal((await first.result).status, "completed");
  const second = session.start({ input: "again" });
  assert.equal((await second.result).summary, "done");

  await session.close();
  assert.throws(
    () => session.start({ input: "closed" }),
    (error) => error instanceof SdkError && error.code === "SESSION_CLOSED",
  );
  await assistant.dispose();
});

test("assistant disposal closes sessions and is idempotent", async () => {
  const fixture = adapters();
  const assistant = createAssistant(fixture);
  const session = await assistant.createSession({ workspaceId: "workspace" });

  await assistant.dispose();
  await assistant.dispose();

  assert.throws(
    () => session.start({ input: "closed" }),
    (error) => error instanceof SdkError && error.code === "SESSION_CLOSED",
  );
  await assert.rejects(
    assistant.createSession({ workspaceId: "workspace" }),
    (error) => error instanceof SdkError && error.code === "ASSISTANT_DISPOSED",
  );
});

test("session creation rejects a provider without streaming", async () => {
  const fixture = adapters();
  fixture.provider.capabilities = async () => ({
    contractVersion: 1,
    streaming: false,
  });
  const assistant = createAssistant(fixture);
  await assert.rejects(
    assistant.createSession({ workspaceId: "workspace" }),
    (error) =>
      error instanceof SdkError && error.code === "UNSUPPORTED_CAPABILITY",
  );
  await assistant.dispose();
});
