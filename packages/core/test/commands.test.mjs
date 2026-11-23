import assert from "node:assert/strict";
import test from "node:test";

import {
  createCommandApprovalRequest,
  createCommandPreview,
  createCommandSpec,
  negotiateCommandCapabilities,
  SdkError,
} from "../dist/index.js";

test("creates an immutable command specification and effect digest", async () => {
  const input = {
    workspaceId: "workspace",
    rationale: "Run the focused test",
    executable: "node",
    arguments: ["--test", "test/focused.test.mjs"],
    cwd: "packages/core",
    environment: { CI: "1", NODE_ENV: "test" },
    timeoutMs: 30_000,
    outputLimitBytes: 32_768,
    isolation: { hardMemoryLimit: false },
  };
  const first = await createCommandSpec(input);
  const second = await createCommandSpec(input);
  assert.equal(first.digest, second.digest);
  assert.match(first.digest, /^[a-f0-9]{64}$/);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(Object.isFrozen(first.arguments), true);
  assert.equal(Object.isFrozen(first.environment), true);
  assert.equal(Object.isFrozen(first.isolation), true);
  assert.deepEqual(first.isolation, {
    filesystem: "workspace-overlay",
    network: "none",
    environment: "minimal",
    process: "isolated-tree",
    hardMemoryLimit: false,
  });
  const changed = await createCommandSpec({
    ...input,
    arguments: ["--test", "test/other.test.mjs"],
  });
  assert.notEqual(changed.digest, first.digest);
});

const sandboxCapabilities = {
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

test("negotiates only enforceable isolation and fails closed", async () => {
  const spec = await createCommandSpec({
    workspaceId: "workspace",
    rationale: "Run isolated tests",
    executable: "node",
  });
  assert.deepEqual(negotiateCommandCapabilities(spec, sandboxCapabilities), {
    mode: "bubblewrap",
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
  });

  for (const capabilities of [
    { ...sandboxCapabilities, available: false, isolationMode: "unavailable" },
    { ...sandboxCapabilities, networkIsolation: false },
    { ...sandboxCapabilities, workspaceOverlay: false },
  ]) {
    assert.throws(
      () => negotiateCommandCapabilities(spec, capabilities),
      (error) =>
        error instanceof SdkError && error.code === "EXECUTOR_UNAVAILABLE",
    );
  }
  const hardLimit = await createCommandSpec({
    workspaceId: "workspace",
    rationale: "Require unavailable memory containment",
    executable: "node",
    isolation: { hardMemoryLimit: true },
  });
  assert.throws(
    () => negotiateCommandCapabilities(hardLimit, sandboxCapabilities),
    (error) => error.code === "EXECUTOR_UNAVAILABLE",
  );
});

test("rejects shell parsing, unsafe cwd, secrets, and invalid bounds", async () => {
  for (const input of [
    { executable: "npm test" },
    { executable: "bash", arguments: ["-c", "npm test"] },
    { executable: "node", cwd: "../outside" },
    { executable: "node", cwd: "/tmp" },
    { executable: "node", arguments: ["bad\0argument"] },
    { executable: "node", timeoutMs: 0 },
    { executable: "node", outputLimitBytes: 2_000_000 },
  ]) {
    await assert.rejects(
      createCommandSpec({
        workspaceId: "workspace",
        rationale: "Invalid command fixture",
        ...input,
      }),
      (error) => error instanceof SdkError && error.code === "COMMAND_INVALID",
    );
  }
  await assert.rejects(
    createCommandSpec({
      workspaceId: "workspace",
      rationale: "Do not pass credentials",
      executable: "node",
      environment: { GEMINI_API_KEY: "secret" },
    }),
    (error) =>
      error instanceof SdkError && error.code === "COMMAND_POLICY_DENIED",
  );
});

test("keeps injection-like arguments literal without rejecting safe arrays", async () => {
  const spec = await createCommandSpec({
    workspaceId: "workspace",
    rationale: "Verify argument boundaries",
    executable: "node",
    arguments: ["script.mjs", "; touch escaped", "$(id)", "a && b"],
  });
  assert.deepEqual(spec.arguments, [
    "script.mjs",
    "; touch escaped",
    "$(id)",
    "a && b",
  ]);
});

test("previews and binds approval to the exact command and active run", async () => {
  const spec = await createCommandSpec({
    workspaceId: "workspace",
    rationale: "Run repository tests",
    executable: "node",
    arguments: ["--test", "test/focused test.mjs"],
    cwd: "packages/core",
    environment: { NODE_ENV: "test", CI: "1" },
    timeoutMs: 20_000,
    outputLimitBytes: 16_384,
  });
  const preview = createCommandPreview(spec);
  assert.equal(preview.display, 'node "--test" "test/focused test.mjs"');
  assert.deepEqual(preview.environmentKeys, ["CI", "NODE_ENV"]);
  assert.match(preview.warning, /untrusted project code/);
  assert.doesNotMatch(JSON.stringify(preview.environmentKeys), /test|1/);

  const approval = await createCommandApprovalRequest({
    spec,
    sessionId: "session-1",
    runId: "run-1",
    expiresInMs: 60_000,
  });
  assert.equal(approval.operationId, spec.id);
  assert.equal(approval.runId, "run-1");
  assert.equal(approval.kind, "command.execute");
  assert.equal(approval.payload.effect.commandDigest, spec.digest);
  assert.equal(approval.payload.effect.workspaceId, "workspace");
  assert.deepEqual(
    JSON.parse(approval.payload.effect.arguments),
    spec.arguments,
  );
  assert.deepEqual(JSON.parse(approval.payload.effect.environmentKeys), [
    "CI",
    "NODE_ENV",
  ]);
  assert.doesNotMatch(JSON.stringify(approval.payload), /NODE_ENV":"test/);

  const otherRun = await createCommandApprovalRequest({
    spec,
    sessionId: "session-1",
    runId: "run-2",
    expiresInMs: 60_000,
  });
  assert.notEqual(otherRun.payloadDigest, approval.payloadDigest);
});
