import assert from "node:assert/strict";
import test from "node:test";

import { createCommandSpec } from "../dist/index.js";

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
