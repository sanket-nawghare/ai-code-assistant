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
  const statuses = Array.isArray(status) ? [...status] : [status];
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
      const executionStatus = statuses.shift() ?? statuses.at(-1) ?? "passed";
      const chunk = {
        schemaVersion: 1,
        executionId: "execution-1",
        stream: executionStatus === "passed" ? "stdout" : "stderr",
        index: 0,
        text:
          executionStatus === "passed" ? "tests passed\n" : "tests failed\n",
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
        status: executionStatus,
        startedAt: "2026-11-23T00:00:00.000Z",
        endedAt: "2026-11-23T00:00:00.010Z",
        durationMs: 10,
        exitCode: executionStatus === "passed" ? 0 : 1,
        output: {
          stdout: executionStatus === "passed" ? "tests passed\n" : "",
          stderr: executionStatus === "passed" ? "" : "tests failed\n",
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

function writableWorkspace() {
  const adapter = workspace();
  const files = new Map([[packageResource.path, packageText]]);
  adapter.capabilities = async () => ({
    contractVersion: 1,
    read: true,
    write: true,
    list: true,
    search: true,
    versions: true,
  });
  const versionFor = (content) => ({
    schemaVersion: 1,
    algorithm: "sha256",
    value: `version-${content.length}-${content}`,
    byteLength: content.length,
    modifiedAt: "2026-11-23T00:00:00.000Z",
  });
  adapter.inspectChange = async ({ resource }) => {
    const content = files.get(resource.path);
    return content === undefined
      ? { schemaVersion: 1, resource, exists: false }
      : {
          schemaVersion: 1,
          resource,
          exists: true,
          content,
          version: versionFor(content),
        };
  };
  adapter.applyChange = async ({ proposal }) => {
    const operations = proposal.operations.map((operation) => {
      const before = files.get(operation.resource.path);
      if (operation.kind === "delete") files.delete(operation.resource.path);
      else files.set(operation.resource.path, operation.content);
      const after = files.get(operation.resource.path);
      return {
        schemaVersion: 1,
        kind: operation.kind,
        resource: operation.resource,
        status: "applied",
        ...(before === undefined ? {} : { beforeVersion: versionFor(before) }),
        ...(after === undefined ? {} : { afterVersion: versionFor(after) }),
      };
    });
    return {
      schemaVersion: 1,
      proposalId: proposal.id,
      digest: proposal.digest,
      status: "applied",
      operations,
    };
  };
  return adapter;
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

class RepairProvider {
  kind = "repair-provider";
  calls = 0;

  async capabilities() {
    return { contractVersion: 1, streaming: true, toolCalls: true };
  }

  async *stream() {
    this.calls += 1;
    if (this.calls === 1 || this.calls === 3) {
      yield {
        type: "tool.call",
        id: `patch-${this.calls}`,
        name: "change_propose",
        arguments: {
          rationale:
            this.calls === 1 ? "Add the implementation" : "Repair the failure",
          operations: [
            this.calls === 1
              ? { kind: "create", path: "src/value.js", content: "bad\n" }
              : { kind: "update", path: "src/value.js", content: "fixed\n" },
          ],
        },
      };
    } else if (this.calls === 2 || this.calls === 4) {
      yield {
        type: "tool.call",
        id: `command-${this.calls}`,
        name: "command_propose",
        arguments: {
          rationale: "Run tests",
          executable: "npm",
          arguments: ["test"],
        },
      };
    } else {
      yield { type: "text.delta", text: "The repair now passes validation." };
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

test("permits one newly approved repair and reruns the same validation after progress", async () => {
  const provider = new RepairProvider();
  const commandExecutor = executor(["failed", "passed"]);
  const assistant = createAssistant({
    provider,
    workspace: writableWorkspace(),
    executor: commandExecutor,
  });
  const session = await assistant.createSession({ workspaceId });
  const run = session.start({
    input: "Implement and validate the value",
    context: {},
    editing: { mode: "apply" },
    execution: {},
  });
  const approvals = [];
  const consuming = (async () => {
    for await (const event of run.events) {
      if (event.type === "approval.requested") {
        approvals.push(event.payload.kind);
        await run.respondToApproval(event.payload.id, {
          decision: "approve_once",
        });
      }
    }
  })();
  const result = await run.result;
  await consuming;

  assert.equal(result.status, "completed", JSON.stringify(result.error));
  assert.deepEqual(approvals, [
    "change.apply",
    "command.execute",
    "change.apply",
    "command.execute",
  ]);
  assert.deepEqual(
    result.commands.map((command) => command.status),
    ["failed", "passed"],
  );
  assert.equal(result.changes.length, 2);
  assert.ok(result.changes.every((change) => change.status === "applied"));
  assert.ok(
    result.changes.every((change) => change.validation.status === "passed"),
  );
  assert.match(result.changes[0].validation.evidence, /npm "test": passed/);
  assert.equal(provider.calls, 5);
  await assistant.dispose();
});

test("stops before proposing a patch beyond the repair budget", async () => {
  const provider = new RepairProvider();
  provider.stream = async function* () {
    this.calls += 1;
    if (this.calls === 1 || this.calls === 3 || this.calls === 5) {
      yield {
        type: "tool.call",
        id: `patch-${this.calls}`,
        name: "change_propose",
        arguments: {
          rationale: `Patch attempt ${this.calls}`,
          operations: [
            this.calls === 1
              ? { kind: "create", path: "src/value.js", content: "bad\n" }
              : {
                  kind: "update",
                  path: "src/value.js",
                  content: `still-bad-${this.calls}\n`,
                },
          ],
        },
      };
    } else {
      yield {
        type: "tool.call",
        id: `command-${this.calls}`,
        name: "command_propose",
        arguments: {
          rationale: "Run tests",
          executable: "npm",
          arguments: ["test"],
        },
      };
    }
    yield { type: "completed" };
  };
  const assistant = createAssistant({
    provider,
    workspace: writableWorkspace(),
    executor: executor(["failed", "failed"]),
  });
  const session = await assistant.createSession({ workspaceId });
  const run = session.start({
    input: "Implement and validate",
    context: {},
    editing: { mode: "apply" },
    execution: {},
  });
  const consuming = (async () => {
    for await (const event of run.events) {
      if (event.type === "approval.requested")
        await run.respondToApproval(event.payload.id, {
          decision: "approve_once",
        });
    }
  })();
  const result = await run.result;
  await consuming;

  assert.equal(result.status, "failed");
  assert.equal(result.error.code, "RESOURCE_LIMIT_EXCEEDED");
  assert.match(result.error.message, /repair-attempt budget/);
  assert.equal(result.changes.length, 2);
  assert.equal(result.commands.length, 2);
  await assistant.dispose();
});

test("stops a repeated failed validation when no patch made progress", async () => {
  const provider = new ValidationProvider();
  provider.stream = async function* () {
    this.calls += 1;
    yield {
      type: "tool.call",
      id: `validate-${this.calls}`,
      name: "command_propose",
      arguments: {
        rationale: "Run tests",
        executable: "npm",
        arguments: ["test"],
      },
    };
    yield { type: "completed" };
  };
  const commandExecutor = executor("failed");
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
          decision: "approve_once",
        });
    }
  })();
  const result = await run.result;
  await consuming;

  assert.equal(result.status, "failed");
  assert.equal(result.error.code, "TOOL_REPEATED_CALL");
  assert.equal(commandExecutor.executions.length, 1);
  assert.match(
    result.summary,
    /Partial result: 0 change proposal\(s\), 1 command/,
  );
  await assistant.dispose();
});

test("fails closed with a partial command preview when isolation is unsupported", async () => {
  const unavailableExecutor = executor();
  unavailableExecutor.capabilities = async () => ({
    contractVersion: 1,
    available: false,
    platform: "linux",
    isolationMode: "unavailable",
    workspaceOverlay: false,
    networkIsolation: false,
    minimalEnvironment: false,
    processTreeTermination: false,
    wallClockTimeout: false,
    outputLimit: false,
    hardCpuLimit: false,
    hardMemoryLimit: false,
    diskQuota: false,
    syscallFilter: false,
    unavailableReason: "user namespaces unavailable",
  });
  const assistant = createAssistant({
    provider: new ValidationProvider(),
    workspace: workspace(),
    executor: unavailableExecutor,
  });
  const session = await assistant.createSession({ workspaceId });
  const run = session.start({ input: "Validate", context: {}, execution: {} });
  const consuming = (async () => {
    for await (const event of run.events) {
      if (event.type === "approval.requested")
        await run.respondToApproval(event.payload.id, {
          decision: "approve_once",
        });
    }
  })();
  const result = await run.result;
  await consuming;

  assert.equal(result.status, "failed");
  assert.equal(result.error.code, "EXECUTOR_UNAVAILABLE");
  assert.equal(result.commands[0].status, "proposed");
  assert.equal(unavailableExecutor.executions.length, 0);
  await assistant.dispose();
});

test("distinguishes failed validation from validation not run and preserves evidence", async () => {
  const provider = new RepairProvider();
  provider.stream = async function* () {
    this.calls += 1;
    if (this.calls === 1)
      yield {
        type: "tool.call",
        id: "initial-patch",
        name: "change_propose",
        arguments: {
          rationale: "Add the implementation",
          operations: [
            { kind: "create", path: "src/value.js", content: "bad\n" },
          ],
        },
      };
    else if (this.calls === 2)
      yield {
        type: "tool.call",
        id: "failed-command",
        name: "command_propose",
        arguments: {
          rationale: "Run tests",
          executable: "npm",
          arguments: ["test"],
        },
      };
    else
      yield {
        type: "text.delta",
        text: "Validation failed; repair is needed.",
      };
    yield { type: "completed" };
  };
  const assistant = createAssistant({
    provider,
    workspace: writableWorkspace(),
    executor: executor("failed"),
  });
  const session = await assistant.createSession({ workspaceId });
  const run = session.start({
    input: "Implement and validate",
    context: {},
    editing: { mode: "apply" },
    execution: {},
  });
  const consuming = (async () => {
    for await (const event of run.events) {
      if (event.type === "approval.requested")
        await run.respondToApproval(event.payload.id, {
          decision: "approve_once",
        });
    }
  })();
  const result = await run.result;
  await consuming;

  assert.equal(result.status, "completed");
  assert.equal(result.commands[0].status, "failed");
  assert.equal(result.changes[0].validation.status, "failed");
  assert.match(result.changes[0].validation.evidence, /exit 1/);
  assert.match(result.changes[0].validation.evidence, /tests failed/);
  assert.deepEqual(result.warnings, []);
  await assistant.dispose();
});

test("records cancellation while an approved validation command is running", async () => {
  let markStarted;
  const started = new Promise((resolve) => {
    markStarted = resolve;
  });
  const commandExecutor = executor();
  commandExecutor.execute = async (request, signal) => {
    markStarted();
    await new Promise((resolve) => {
      if (signal.aborted) resolve();
      else signal.addEventListener("abort", resolve, { once: true });
    });
    return {
      schemaVersion: 1,
      id: "cancelled-execution",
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
      status: "cancelled",
      startedAt: "2026-11-23T00:00:00.000Z",
      endedAt: "2026-11-23T00:00:00.010Z",
      durationMs: 10,
      exitCode: null,
      signal: "SIGTERM",
      output: {
        stdout: "",
        stderr: "",
        capturedBytes: 0,
        omittedBytes: 0,
        truncated: false,
      },
      isolation: request.isolation,
      workspaceChanges: [],
    };
  };
  const assistant = createAssistant({
    provider: new ValidationProvider(),
    workspace: workspace(),
    executor: commandExecutor,
  });
  const session = await assistant.createSession({ workspaceId });
  const run = session.start({ input: "Validate", context: {}, execution: {} });
  const consuming = (async () => {
    for await (const event of run.events) {
      if (event.type === "approval.requested")
        await run.respondToApproval(event.payload.id, {
          decision: "approve_once",
        });
    }
  })();
  await started;
  await run.cancel("user cancelled validation");
  const result = await run.result;
  await consuming;

  assert.equal(result.status, "cancelled");
  assert.equal(result.commands[0].status, "cancelled");
  assert.match(result.summary, /Partial result/);
  await assistant.dispose();
});
