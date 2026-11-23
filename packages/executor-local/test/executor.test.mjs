import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { openLocalExecutor } from "@ai-code-assistant/executor-local";

test("probes Bubblewrap capabilities and never advertises a weaker fallback", async () => {
  const root = await mkdtemp(join(tmpdir(), "executor-local-"));
  await writeFile(join(root, "fixture.txt"), "fixture\n");
  const executor = await openLocalExecutor({
    root,
    workspaceId: "fixture",
  });
  const capabilities = await executor.capabilities();
  if (capabilities.available) {
    assert.equal(capabilities.isolationMode, "bubblewrap");
    assert.equal(capabilities.workspaceOverlay, true);
    assert.equal(capabilities.networkIsolation, true);
    assert.equal(capabilities.minimalEnvironment, true);
    assert.equal(capabilities.processTreeTermination, true);
  } else {
    assert.equal(capabilities.isolationMode, "unavailable");
    assert.equal(capabilities.workspaceOverlay, false);
    assert.equal(capabilities.networkIsolation, false);
    assert.match(capabilities.unavailableReason, /bubblewrap|platform/);
  }
});

test("reports missing Bubblewrap as unavailable", async () => {
  const root = await mkdtemp(join(tmpdir(), "executor-local-missing-"));
  const executor = await openLocalExecutor({
    root,
    workspaceId: "fixture",
    bwrapPath: join(root, "missing-bwrap"),
  });
  assert.deepEqual(await executor.capabilities(), {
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
    unavailableReason: "bubblewrap-probe-failed",
  });
});
