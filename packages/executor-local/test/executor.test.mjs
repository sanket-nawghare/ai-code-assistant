import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import {
  createCommandSpec,
  negotiateCommandCapabilities,
} from "@ai-code-assistant/core";
import { openLocalExecutor } from "@ai-code-assistant/executor-local";

async function fakeBubblewrap(root) {
  const path = join(root, "fake-bwrap");
  await writeFile(
    path,
    `#!/bin/sh
overlay=""
work="/workspace"
while [ "$#" -gt 0 ] && [ "$1" != "--" ]; do
  case "$1" in
    --overlay-src) overlay="$2"; shift 2 ;;
    --setenv) export "$2=$3"; shift 3 ;;
    --chdir) work="$2"; shift 2 ;;
    --ro-bind)
      [ "$3" = "/runtime/command" ] && runtime="$2"
      shift 3 ;;
    --dir|--proc|--dev|--tmpfs|--tmp-overlay|--cap-drop) shift 2 ;;
    *) shift ;;
  esac
done
shift
[ "$1" = "/usr/bin/touch" ] && exit 0
case "$work" in
  /workspace*) cd "$overlay\${work#/workspace}" || exit 125 ;;
esac
command="$1"
shift
case "$command" in
  /runtime/command/*) command="$runtime\${command#/runtime/command}" ;;
esac
exec "$command" "$@"
`,
  );
  await chmod(path, 0o700);
  return path;
}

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

async function processTreeFixture(root) {
  await writeFile(
    join(root, "tree.mjs"),
    `import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
  stdio: "ignore",
});
writeFileSync("child.pid", String(child.pid));
console.log("tree-started");
setInterval(() => {}, 1000);
`,
  );
}

async function treeExecutor(root) {
  return openLocalExecutor({
    root,
    workspaceId: "fixture",
    bwrapPath: await fakeBubblewrap(root),
    allowedExecutables: ["node"],
    executableSearchPaths: [dirname(process.execPath)],
    terminationGraceMs: 25,
  });
}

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

test("streams redacted bounded stdout and records a truthful receipt", async () => {
  const root = await mkdtemp(join(tmpdir(), "executor-local-output-"));
  const bwrapPath = await fakeBubblewrap(root);
  const executor = await openLocalExecutor({
    root,
    workspaceId: "fixture",
    bwrapPath,
    allowedExecutables: ["printf"],
    executableSearchPaths: ["/usr/bin"],
  });
  const spec = await createCommandSpec({
    workspaceId: "fixture",
    rationale: "Capture bounded output",
    executable: "printf",
    arguments: ["secret-value-and-more"],
    environment: { TEST_VALUE: "secret-value" },
    outputLimitBytes: 14,
  });
  const isolation = negotiateCommandCapabilities(
    spec,
    await executor.capabilities(),
  );
  const chunks = [];
  const receipt = await executor.execute(
    { spec, isolation, onOutput: (chunk) => chunks.push(chunk) },
    new AbortController().signal,
  );
  assert.equal(receipt.status, "passed");
  assert.equal(receipt.exitCode, 0);
  assert.equal(receipt.output.stdout, "[REDACTED]-and");
  assert.equal(receipt.output.truncated, true);
  assert.equal(receipt.output.capturedBytes, 14);
  assert.ok(receipt.output.omittedBytes > 0);
  assert.deepEqual(
    chunks.map((chunk) => chunk.index),
    [0],
  );
  assert.equal(chunks[0].stream, "stdout");
  assert.doesNotMatch(JSON.stringify(receipt.output), /secret-value/);
});

test("records stderr and nonzero exit without converting it to adapter failure", async () => {
  const root = await mkdtemp(join(tmpdir(), "executor-local-failure-"));
  const executor = await openLocalExecutor({
    root,
    workspaceId: "fixture",
    bwrapPath: await fakeBubblewrap(root),
    allowedExecutables: ["ls"],
    executableSearchPaths: ["/usr/bin"],
  });
  const spec = await createCommandSpec({
    workspaceId: "fixture",
    rationale: "Exercise a failing validation",
    executable: "ls",
    arguments: ["missing-fixture"],
  });
  const isolation = negotiateCommandCapabilities(
    spec,
    await executor.capabilities(),
  );
  const receipt = await executor.execute(
    { spec, isolation },
    new AbortController().signal,
  );
  assert.equal(receipt.status, "failed");
  assert.notEqual(receipt.exitCode, 0);
  assert.match(receipt.output.stderr, /missing-fixture/);
  assert.ok(receipt.durationMs >= 0);
  assert.equal(receipt.isolation.mode, "bubblewrap");
});

async function assertProcessGone(pid) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      process.kill(pid, 0);
      await new Promise((resolve) => setTimeout(resolve, 10));
    } catch (error) {
      if (error.code === "ESRCH") return;
      throw error;
    }
  }
  assert.fail(`tracked child ${pid} survived termination`);
}

async function waitForPid(root) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try {
      return Number(await readFile(join(root, "child.pid")));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
  assert.fail("process tree did not write its child PID");
}

test("times out and terminates the tracked process tree", async () => {
  const root = await mkdtemp(join(tmpdir(), "executor-local-timeout-"));
  await processTreeFixture(root);
  const executor = await treeExecutor(root);
  const spec = await createCommandSpec({
    workspaceId: "fixture",
    rationale: "Exercise timeout containment",
    executable: "node",
    arguments: ["tree.mjs"],
    timeoutMs: 500,
  });
  const isolation = negotiateCommandCapabilities(
    spec,
    await executor.capabilities(),
  );
  const receipt = await executor.execute(
    { spec, isolation },
    new AbortController().signal,
  );
  assert.equal(receipt.status, "timed-out");
  await assertProcessGone(await waitForPid(root));
});

test("cancellation and adapter disposal terminate active process trees", async () => {
  for (const mode of ["cancel", "dispose"]) {
    const root = await mkdtemp(join(tmpdir(), `executor-local-${mode}-`));
    await processTreeFixture(root);
    const executor = await treeExecutor(root);
    const spec = await createCommandSpec({
      workspaceId: "fixture",
      rationale: `Exercise ${mode} containment`,
      executable: "node",
      arguments: ["tree.mjs"],
      timeoutMs: 5_000,
    });
    const isolation = negotiateCommandCapabilities(
      spec,
      await executor.capabilities(),
    );
    const controller = new AbortController();
    const running = executor.execute({ spec, isolation }, controller.signal);
    const pid = await waitForPid(root);
    if (mode === "cancel") controller.abort(new Error("test cancel"));
    else await executor.dispose();
    const receipt = await running;
    assert.equal(receipt.status, "cancelled");
    await assertProcessGone(pid);
  }
});
