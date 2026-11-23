import assert from "node:assert/strict";
import test from "node:test";

import { createCommandSpec, SdkError } from "../dist/index.js";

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
