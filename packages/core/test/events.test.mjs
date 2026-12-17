import assert from "node:assert/strict";
import test from "node:test";

import { createAssistant, SdkError } from "../dist/index.js";

const workspace = {
  kind: "fake-workspace",
  async capabilities() {
    return { contractVersion: 1, read: true, write: false };
  },
};

async function collect(iterable) {
  const values = [];
  for await (const value of iterable) values.push(value);
  return values;
}

test("events are ordered and end in exactly one matching terminal event", async () => {
  const provider = {
    kind: "fake-provider",
    async capabilities() {
      return { contractVersion: 1, streaming: true };
    },
    async *stream() {
      yield { type: "text.delta", text: "hello " };
      yield { type: "text.delta", text: "world" };
      yield { type: "completed" };
    },
  };
  const assistant = createAssistant({ provider, workspace });
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const run = session.start({ input: "hello" });
  const eventsPromise = collect(run.events);
  const result = await run.result;
  const events = await eventsPromise;

  assert.deepEqual(
    events.map((event) => event.sequence),
    events.map((_, index) => index + 1),
  );
  assert.deepEqual(
    events.map((event) => event.type),
    [
      "run.started",
      "provider.disclosed",
      "message.delta",
      "message.delta",
      "message.completed",
      "run.completed",
    ],
  );
  assert.equal(result.status, "completed");
  assert.equal(events.at(-1).payload.summary, result.summary);
  assert.equal(
    events.filter((event) => event.type.startsWith("run.")).length,
    2,
  );
  await assistant.dispose();
});

test("event stream rejects a second consumer", async () => {
  const provider = {
    kind: "fake-provider",
    async capabilities() {
      return { contractVersion: 1, streaming: true };
    },
    async *stream() {
      yield { type: "completed" };
    },
  };
  const assistant = createAssistant({ provider, workspace });
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const run = session.start({ input: "hello" });

  run.events[Symbol.asyncIterator]();
  assert.throws(
    () => run.events[Symbol.asyncIterator](),
    (error) =>
      error instanceof SdkError &&
      error.code === "EVENT_STREAM_ALREADY_CONSUMED",
  );
  await run.result;
  await assistant.dispose();
});

test("provider errors become structured terminal results and events", async () => {
  const provider = {
    kind: "fake-provider",
    async capabilities() {
      return { contractVersion: 1, streaming: true };
    },
    async *stream() {
      yield* [];
      throw new SdkError("PROVIDER_UNAVAILABLE", "Provider unavailable.", {
        retryable: true,
      });
    },
  };
  const assistant = createAssistant({ provider, workspace });
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const run = session.start({ input: "hello" });
  const eventsPromise = collect(run.events);
  const result = await run.result;
  const events = await eventsPromise;

  assert.equal(result.status, "failed");
  assert.deepEqual(result.error, {
    code: "PROVIDER_UNAVAILABLE",
    message: "Provider unavailable.",
    retryable: true,
  });
  assert.deepEqual(
    events.map((event) => event.type),
    ["run.started", "provider.disclosed", "run.failed"],
  );
  assert.deepEqual(events[2].payload.error, result.error);
  await assistant.dispose();
});

test("slow consumers receive truncation evidence and terminal control events", async () => {
  const provider = {
    kind: "fake-provider",
    async capabilities() {
      return { contractVersion: 1, streaming: true };
    },
    async *stream() {
      for (let index = 0; index < 100; index += 1) {
        yield { type: "text.delta", text: `chunk-${index}-xxxxxxxxxxxxxxxx` };
      }
      yield { type: "completed" };
    },
  };
  const assistant = createAssistant({
    provider,
    workspace,
    limits: { eventQueueBytes: 512 },
  });
  const session = await assistant.createSession({ workspaceId: "workspace" });
  const run = session.start({ input: "hello" });

  const result = await run.result;
  const events = await collect(run.events);

  assert.equal(result.status, "completed");
  assert.ok(events.some((event) => event.type === "output.truncated"));
  assert.equal(events.at(-1).type, "run.completed");
  assert.deepEqual(
    events.map((event) => event.sequence),
    events.map((_, index) => index + 1),
  );
  assert.ok(events.length < 12, "data queue remains bounded");
  await assistant.dispose();
});
