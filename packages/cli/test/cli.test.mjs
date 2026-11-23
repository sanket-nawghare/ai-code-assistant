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

function editingFixture(applyChange) {
  const fixture = dependencies({
    environment: { GEMINI_API_KEY: "secret" },
    createProvider() {
      let calls = 0;
      return {
        kind: "editing-cli-fixture",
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
                rationale: "Apply a CLI edit",
                operations: [
                  {
                    kind: "update",
                    path: "README.md",
                    content: "changed\n",
                  },
                ],
              },
            };
          } else yield { type: "text.delta", text: "Editing complete." };
          yield { type: "completed" };
        },
      };
    },
  });
  const opened = fixture.openWorkspace;
  fixture.openWorkspace = async (...args) => {
    const result = await opened(...args);
    result.adapter.capabilities = async () => ({
      contractVersion: 1,
      read: true,
      write: true,
      list: true,
      search: true,
      versions: true,
    });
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
    result.adapter.applyChange = applyChange;
    return result;
  };
  return fixture;
}

test("CLI application denies by default and applies only with explicit approval", async () => {
  let applications = 0;
  const applyChange = async ({ proposal }) => {
    applications += 1;
    return {
      schemaVersion: 1,
      proposalId: proposal.id,
      digest: proposal.digest,
      status: "applied",
      operations: [],
    };
  };
  const denied = editingFixture(applyChange);
  assert.equal(
    await runCli(["--apply", "change readme"], denied),
    CLI_EXIT.failure,
  );
  assert.equal(applications, 0);
  assert.match(denied.stderr.value(), /denied/i);

  const approved = editingFixture(applyChange);
  assert.equal(
    await runCli(["--apply", "--approve", "change readme"], approved),
    CLI_EXIT.success,
  );
  assert.equal(applications, 1);
  assert.match(approved.stdout.value(), /Applied 0 reviewed operation/);
});

test("runs an explicitly approved validation command and renders evidence", async () => {
  let calls = 0;
  let executions = 0;
  const fixture = dependencies({
    environment: { GEMINI_API_KEY: "secret" },
    createProvider: () => ({
      kind: "validation-cli-fixture",
      async capabilities() {
        return { contractVersion: 1, streaming: true, toolCalls: true };
      },
      async *stream() {
        calls += 1;
        if (calls === 1)
          yield {
            type: "tool.call",
            id: "validation",
            name: "command_propose",
            arguments: {
              rationale: "Run the configured checks",
              executable: "npm",
              arguments: ["test"],
            },
          };
        else yield { type: "text.delta", text: "Checks passed." };
        yield { type: "completed" };
      },
    }),
    openExecutor: async () => ({
      kind: "validation-cli-executor",
      async capabilities() {
        return {
          contractVersion: 1,
          available: true,
          platform: "linux",
          isolationMode: "bubblewrap",
          workspaceOverlay: true,
          networkIsolation: true,
          minimalEnvironment: true,
          processTreeTermination: true,
          wallClockTimeout: true,
          outputLimit: true,
          hardCpuLimit: false,
          hardMemoryLimit: false,
          diskQuota: false,
          syscallFilter: false,
        };
      },
      async execute(request) {
        executions += 1;
        request.onOutput?.({
          schemaVersion: 1,
          executionId: "cli-execution",
          stream: "stdout",
          index: 0,
          text: "all tests passed\n",
          byteLength: 17,
        });
        return {
          schemaVersion: 1,
          id: "cli-execution",
          command: {
            specId: request.spec.id,
            digest: request.spec.digest,
            workspaceId: "fixture",
            executable: "npm",
            arguments: ["test"],
            cwd: ".",
            environmentKeys: [],
            timeoutMs: request.spec.timeoutMs,
            outputLimitBytes: request.spec.outputLimitBytes,
          },
          status: "passed",
          startedAt: "2026-11-23T00:00:00.000Z",
          endedAt: "2026-11-23T00:00:00.010Z",
          durationMs: 10,
          exitCode: 0,
          output: {
            stdout: "all tests passed\n",
            stderr: "",
            capturedBytes: 17,
            omittedBytes: 0,
            truncated: false,
          },
          isolation: request.isolation,
          workspaceChanges: [],
        };
      },
      async cancel() {
        return {
          schemaVersion: 1,
          executionId: "cli-execution",
          found: false,
          requestedAt: new Date().toISOString(),
        };
      },
      async reconcile() {
        return { schemaVersion: 1, uncertainties: [] };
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
    return result;
  };

  const exit = await runCli(
    ["--validate", "--approve", "validate the project"],
    fixture,
  );
  assert.equal(exit, CLI_EXIT.success, fixture.stderr.value());
  assert.equal(executions, 1);
  assert.match(fixture.stdout.value(), /Proposed validation: npm "test"/);
  assert.match(fixture.stdout.value(), /all tests passed/);
  assert.match(fixture.stdout.value(), /Validation passed \(exit 0\)/);
});

test("CLI presents actionable apply conflicts", async () => {
  const fixture = editingFixture(async () => {
    throw new SdkError("CHANGE_CONFLICT", "Reviewed base is stale.", {
      details: { path: "README.md" },
      userAction: "Review a new proposal against current content.",
    });
  });
  assert.equal(
    await runCli(["--apply", "--approve", "change readme"], fixture),
    CLI_EXIT.failure,
  );
  assert.match(fixture.stderr.value(), /Reviewed base is stale/);
  assert.match(fixture.stderr.value(), /Path: README\.md/);
  assert.match(fixture.stderr.value(), /Action: Review a new proposal/);
});

test("CLI recovers an explicit reference without provider credentials", async () => {
  const fixture = dependencies({
    openWorkspace: async () => ({
      workspaceId: "fixture",
      adapter: {
        kind: "recovery-cli-fixture",
        async capabilities() {
          return { contractVersion: 1, read: true, write: true };
        },
        async reconcileChanges() {
          return {
            schemaVersion: 1,
            recoveries: [
              {
                schemaVersion: 1,
                id: "recovery:digest",
                proposalId: "proposal",
                digest: "digest",
                workspaceId: "fixture",
                completedOperations: 1,
                affectedPaths: ["README.md"],
              },
            ],
          };
        },
        async recoverChange({ recovery }) {
          return {
            schemaVersion: 1,
            recoveryId: recovery.id,
            digest: recovery.digest,
            status: "recovered",
            operations: [],
          };
        },
      },
    }),
    createProvider() {
      throw new Error("recovery must not create a remote provider");
    },
  });
  assert.equal(
    await runCli(["--recover", "digest", "--approve"], fixture),
    CLI_EXIT.success,
  );
  assert.match(fixture.stdout.value(), /Recovered 0 operation/);
});
