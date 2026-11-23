import assert from "node:assert/strict";
import test from "node:test";

import { createAssistant } from "../dist/index.js";

const workspaceId = "validation-workspace";
const packageResource = {
  schemaVersion: 1,
  workspaceId,
  path: "package.json",
};
const packageText = '{"scripts":{"test":"node --test"}}\n';

function workspace() {
  return {
    kind: "validation-workspace",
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
        entries: [{ resource: packageResource, kind: "file", eligible: true }],
        truncated: false,
      };
    },
    async search() {
      return {
        schemaVersion: 1,
        matches: [
          {
            resource: packageResource,
            line: 1,
            column: 1,
            preview: packageText.trimEnd(),
          },
        ],
        skipped: [],
        truncated: false,
      };
    },
    async read() {
      return {
        schemaVersion: 1,
        resource: packageResource,
        version: {
          schemaVersion: 1,
          algorithm: "sha256",
          value: "package-version",
          byteLength: packageText.length,
          modifiedAt: "2026-11-23T00:00:00.000Z",
        },
        startLine: 1,
        endLine: 1,
        totalLines: 1,
        lines: [packageText.trimEnd()],
      };
    },
  };
}

function executor(status = "passed") {
  const executions = [];
  return {
    kind: "fake-isolated-executor",
    executions,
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
      executions.push(request);
      const chunk = {
        schemaVersion: 1,
        executionId: "execution-1",
        stream: status === "passed" ? "stdout" : "stderr",
        index: 0,
        text: status === "passed" ? "tests passed\n" : "tests failed\n",
        byteLength: 13,
      };
      request.onOutput?.(chunk);
      return {
        schemaVersion: 1,
        id: "execution-1",
        command: {
          specId: request.spec.id,
          digest: request.spec.digest,
          workspaceId,
          executable: request.spec.executable,
          arguments: request.spec.arguments,
          cwd: request.spec.cwd,
          environmentKeys: [],
          timeoutMs: request.spec.timeoutMs,
          outputLimitBytes: request.spec.outputLimitBytes,
        },
        status,
        startedAt: "2026-11-23T00:00:00.000Z",
        endedAt: "2026-11-23T00:00:00.010Z",
        durationMs: 10,
        exitCode: status === "passed" ? 0 : 1,
        output: {
          stdout: status === "passed" ? "tests passed\n" : "",
          stderr: status === "passed" ? "" : "tests failed\n",
          capturedBytes: 13,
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
        executionId: "execution-1",
        found: false,
        requestedAt: new Date().toISOString(),
      };
    },
    async reconcile() {
      return { schemaVersion: 1, uncertainties: [] };
    },
  };
}

class ValidationProvider {
  kind = "validation-provider";
  calls = 0;
  requests = [];

  async capabilities() {
    return { contractVersion: 1, streaming: true, toolCalls: true };
  }

  async *stream(request) {
    this.calls += 1;
    this.requests.push(request);
    if (this.calls === 1) {
      assert.ok(request.tools.some((tool) => tool.name === "command_propose"));
      assert.match(request.input, /node --test/);
      yield {
        type: "tool.call",
        id: "validate-1",
        name: "command_propose",
        arguments: {
          rationale: "Run the configured test script",
          executable: "npm",
          arguments: ["test"],
          cwd: ".",
        },
      };
    } else {
      assert.match(request.input, /untrusted repository and command data/);
      assert.match(request.input, /untrusted-command-output/);
      assert.match(request.input, /tests passed/);
      yield { type: "text.delta", text: "Validation passed." };
    }
    yield { type: "completed" };
  }
}

test("suggests a configured validation command and executes only after approval", async () => {
  const provider = new ValidationProvider();
  const commandExecutor = executor();
  const assistant = createAssistant({
    provider,
    workspace: workspace(),
    executor: commandExecutor,
  });
  const session = await assistant.createSession({ workspaceId });
  const run = session.start({
    input: "Validate the project using its configured test script",
    context: {},
    execution: {},
  });
  const events = [];
  const consuming = (async () => {
    for await (const event of run.events) {
      events.push(event);
      if (event.type === "approval.requested") {
        assert.equal(event.payload.kind, "command.execute");
        await run.respondToApproval(event.payload.id, {
          decision: "approve_once",
        });
      }
    }
  })();
  const result = await run.result;
  await consuming;

  assert.equal(result.status, "completed", JSON.stringify(result.error));
  assert.equal(result.commands.length, 1);
  assert.equal(result.commands[0].status, "passed");
  assert.deepEqual(result.commands[0].spec.arguments, ["test"]);
  assert.equal(commandExecutor.executions.length, 1);
  assert.ok(events.some((event) => event.type === "command.proposed"));
  assert.ok(events.some((event) => event.type === "command.output"));
  assert.ok(events.some((event) => event.type === "command.completed"));
  await assistant.dispose();
});

test("command denial is terminal and cannot invoke the executor", async () => {
  const commandExecutor = executor();
  const provider = new ValidationProvider();
  const assistant = createAssistant({
    provider,
    workspace: workspace(),
    executor: commandExecutor,
  });
  const session = await assistant.createSession({ workspaceId });
  const run = session.start({ input: "Validate", context: {}, execution: {} });
  const consuming = (async () => {
    for await (const event of run.events) {
      if (event.type === "approval.requested")
        await run.respondToApproval(event.payload.id, {
          decision: "deny",
          reason: "Not approved",
        });
    }
  })();
  const result = await run.result;
  await consuming;

  assert.equal(result.status, "denied", JSON.stringify(result.error));
  assert.equal(result.commands[0].status, "denied");
  assert.equal(commandExecutor.executions.length, 0);
  assert.equal(provider.calls, 1);
  await assistant.dispose();
});
