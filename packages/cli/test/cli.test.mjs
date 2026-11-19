import assert from "node:assert/strict";
import test from "node:test";

import { CLI_EXIT, runCli } from "@ai-code-assistant/cli";
import {
  DeterministicFakeProvider,
  EphemeralSessionStore,
  SdkError,
} from "@ai-code-assistant/core";

function writer() {
  let value = "";
  return {
    write(chunk) {
      value += chunk;
    },
    value() {
      return value;
    },
  };
}

function dependencies(overrides = {}) {
  const stdout = writer();
  const stderr = writer();
  return {
    stdout,
    stderr,
    environment: {},
    readTextFile: async () => {
      const error = new Error("missing");
      error.code = "ENOENT";
      throw error;
    },
    createProvider: () =>
      new DeterministicFakeProvider({
        type: "success",
        chunks: ["hello"],
      }),
    openWorkspace: async () => ({
      workspaceId: "fixture",
      adapter: {
        kind: "fixture-workspace",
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
            entries: [
              {
                resource: {
                  schemaVersion: 1,
                  workspaceId: "fixture",
                  path: "README.md",
                },
                kind: "file",
                byteLength: 11,
                eligible: true,
              },
            ],
            truncated: false,
          };
        },
        async search({ query }) {
          return {
            schemaVersion: 1,
            matches:
              query.toLowerCase() === "hello"
                ? [
                    {
                      resource: {
                        schemaVersion: 1,
                        workspaceId: "fixture",
                        path: "README.md",
                      },
                      line: 1,
                      column: 1,
                      preview: "hello world",
                    },
                  ]
                : [],
            skipped: [],
            truncated: false,
          };
        },
        async read({ resource }) {
          return {
            schemaVersion: 1,
            resource,
            version: {
              schemaVersion: 1,
              algorithm: "sha256",
              value: "fixture-version",
              byteLength: 11,
              modifiedAt: "2026-01-01T00:00:00.000Z",
            },
            startLine: 1,
            endLine: 1,
            totalLines: 1,
            lines: ["hello world"],
          };
        },
      },
    }),
    ...overrides,
  };
}

test("loads provider configuration from an env file and renders text", async () => {
  let received;
  const fixture = dependencies({
    readTextFile: async () =>
      "AI_CODE_ASSISTANT_PROVIDER=gemini\nGEMINI_API_KEY=file-secret\nAI_CODE_ASSISTANT_MODEL=test-model\n",
    createProvider(config) {
      received = config;
      return new DeterministicFakeProvider({
        type: "success",
        chunks: ["hello"],
      });
    },
  });
  assert.equal(await runCli(["say", "hello"], fixture), CLI_EXIT.success);
  assert.deepEqual(received, {
    provider: "gemini",
    apiKey: "file-secret",
    model: "test-model",
  });
  assert.match(fixture.stdout.value(), /^hello\n\nSources:\n/);
  assert.match(fixture.stdout.value(), /README\.md:1-1 \[current\]/);
  assert.equal(fixture.stderr.value(), "");
});

test("emits newline-delimited JSON events and terminal result", async () => {
  const fixture = dependencies({ environment: { GEMINI_API_KEY: "secret" } });
  assert.equal(
    await runCli(["--json", "--prompt", "hello"], fixture),
    CLI_EXIT.success,
  );
  const records = fixture.stdout
    .value()
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(records[0].kind, "event");
  assert.equal(records.at(-1).kind, "result");
  assert.equal(records.at(-1).result.status, "completed");
});

test("returns stable statuses for configuration and authentication errors", async () => {
  const missing = dependencies();
  assert.equal(await runCli(["hello"], missing), CLI_EXIT.usage);
  assert.match(missing.stderr.value(), /GEMINI_API_KEY/);

  const authentication = dependencies({
    environment: { GEMINI_API_KEY: "secret" },
    createProvider: () => ({
      kind: "authentication-failure",
      async capabilities() {
        return { contractVersion: 1, streaming: true };
      },
      stream() {
        return {
          [Symbol.asyncIterator]() {
            return {
              async next() {
                throw new SdkError(
                  "PROVIDER_AUTHENTICATION",
                  "Credentials were rejected.",
                );
              },
            };
          },
        };
      },
    }),
  });
  assert.equal(
    await runCli(["hello"], authentication),
    CLI_EXIT.authentication,
  );
});

test("rejects unsupported configured providers without exposing secrets", async () => {
  const fixture = dependencies({
    environment: {
      AI_CODE_ASSISTANT_PROVIDER: "unknown",
      GEMINI_API_KEY: "do-not-print",
    },
  });
  assert.equal(await runCli(["hello"], fixture), CLI_EXIT.usage);
  assert.doesNotMatch(fixture.stderr.value(), /do-not-print/);
});

test("maps host disconnect to bounded interruption", async () => {
  const controller = new AbortController();
  const fixture = dependencies({
    environment: { GEMINI_API_KEY: "secret" },
    signal: controller.signal,
    createProvider: () =>
      new DeterministicFakeProvider({
        type: "slow",
        chunks: ["late"],
        delayMs: 10_000,
      }),
  });
  const completion = runCli(["hello"], fixture);
  controller.abort(new Error("host disconnected"));
  assert.equal(await completion, CLI_EXIT.interrupted);
  assert.doesNotMatch(fixture.stderr.value(), /secret/);
});

test("resolves an explicit repository selection", async () => {
  let selectedRoot;
  const fixture = dependencies({
    cwd: "/work",
    environment: { GEMINI_API_KEY: "secret" },
  });
  const originalOpen = fixture.openWorkspace;
  fixture.openWorkspace = async (root) => {
    selectedRoot = root;
    return originalOpen(root);
  };
  assert.equal(
    await runCli(["--workspace", "project", "hello"], fixture),
    CLI_EXIT.success,
  );
  assert.equal(selectedRoot, "/work/project");
});

test("enables session persistence only with an explicit directory", async () => {
  let selectedDirectory;
  let selectedExclusions;
  const fixture = dependencies({
    cwd: "/work",
    environment: { GEMINI_API_KEY: "secret" },
    async openSessionStore(directory) {
      selectedDirectory = directory;
      return new EphemeralSessionStore();
    },
  });
  const originalOpen = fixture.openWorkspace;
  fixture.openWorkspace = async (root, exclude) => {
    selectedExclusions = exclude;
    return originalOpen(root, exclude);
  };
  assert.equal(
    await runCli(["--session-dir", ".assistant-state", "hello"], fixture),
    CLI_EXIT.success,
  );
  assert.equal(selectedDirectory, "/work/.assistant-state");
  assert.deepEqual(selectedExclusions, [
    ".assistant-state",
    ".assistant-state/**",
  ]);
});

test("renders an explicitly approved edit preview without writing", async () => {
  let calls = 0;
  const fixture = dependencies({
    environment: { GEMINI_API_KEY: "secret" },
    createProvider: () => ({
      kind: "editing-fixture",
      async capabilities() {
        return { contractVersion: 1, streaming: true, toolCalls: true };
      },
      async *stream() {
        calls += 1;
        if (calls === 1) {
          yield {
            type: "tool.call",
            id: "edit",
            name: "change_propose",
            arguments: {
              rationale: "Update the greeting",
              operations: [
                { kind: "update", path: "README.md", content: "hello cli\n" },
              ],
            },
          };
        } else {
          yield { type: "text.delta", text: "Preview ready." };
        }
        yield { type: "completed" };
      },
    }),
  });
  const opened = fixture.openWorkspace;
  fixture.openWorkspace = async (...args) => {
    const result = await opened(...args);
    result.adapter.search = async () => ({
      schemaVersion: 1,
      matches: [
        {
          resource: {
            schemaVersion: 1,
            workspaceId: "fixture",
            path: "README.md",
          },
          line: 1,
          column: 1,
          preview: "hello world",
        },
      ],
      skipped: [],
      truncated: false,
    });
    result.adapter.inspectChange = async ({ resource }) => ({
      schemaVersion: 1,
      resource,
      exists: true,
      version: {
        schemaVersion: 1,
        algorithm: "sha256",
        value: "fixture-version",
        byteLength: 11,
        modifiedAt: "2026-01-01T00:00:00.000Z",
      },
      content: "hello world",
    });
    return result;
  };

  const exit = await runCli(
    ["--preview", "--approve", "update greeting"],
    fixture,
  );
  assert.equal(exit, CLI_EXIT.success, fixture.stderr.value());
  assert.match(fixture.stdout.value(), /Proposed change: Update the greeting/);
  assert.match(fixture.stdout.value(), /-hello world/);
  assert.match(fixture.stdout.value(), /\+hello cli/);
});
