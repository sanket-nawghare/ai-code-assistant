import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { createAssistant } from "../packages/core/dist/index.js";
import { openLocalWorkspace } from "../packages/workspace-local/dist/index.js";

const repositoryRoot = dirname(dirname(fileURLToPath(import.meta.url)));

class EvidenceEvaluationProvider {
  kind = "deterministic-evidence-evaluator";

  constructor(task) {
    this.task = task;
  }

  async capabilities() {
    return { contractVersion: 1, streaming: true, toolCalls: false };
  }

  async disclosure() {
    return {
      schemaVersion: 1,
      provider: "deterministic-evidence-evaluator",
      model: "citation-template-v1",
      remote: false,
      requestStorage: "disabled",
    };
  }

  async *stream(request) {
    const ranges = new Map();
    for (const match of request.input.matchAll(
      /\[([^:\]\n]+):(\d+)-(\d+); origin=[^\]]+\]/g,
    )) {
      ranges.set(match[1], {
        startLine: Number(match[2]),
        endLine: Number(match[3]),
      });
    }
    const missing = this.task.requiredPaths.filter((path) => !ranges.has(path));
    const sourceList = this.task.requiredPaths
      .map((path) => {
        const range = ranges.get(path);
        return range
          ? `${path}:${range.startLine}-${range.endLine}`
          : undefined;
      })
      .filter(Boolean)
      .join("; ");
    const text =
      missing.length > 0
        ? `Insufficient evidence: ${missing.join(", ")}`
        : `${this.task.answer} Sources: ${sourceList}`;
    yield { type: "text.delta", text };
    yield { type: "completed" };
  }
}

function citations(summary) {
  return [...summary.matchAll(/([^;\s]+):(\d+)-(\d+)/g)].map((match) => ({
    path: match[1],
    startLine: Number(match[2]),
    endLine: Number(match[3]),
  }));
}

export async function evaluateRepositoryQa() {
  const definition = JSON.parse(
    await readFile(
      join(repositoryRoot, "evaluation/repository-qa-tasks.json"),
      "utf8",
    ),
  );
  const results = [];
  for (const task of definition.tasks) {
    const workspace = await openLocalWorkspace({
      root: join(repositoryRoot, "tests/fixtures/repository-qa", task.fixture),
    });
    const assistant = createAssistant({
      provider: new EvidenceEvaluationProvider(task),
      workspace,
      limits: { modelCalls: 1, toolCalls: 0 },
    });
    try {
      const session = await assistant.createSession({
        workspaceId: workspace.workspaceId,
      });
      const run = session.start({ input: task.prompt, context: {} });
      const events = [];
      const consuming = (async () => {
        for await (const event of run.events) events.push(event);
      })();
      const result = await run.result;
      await consuming;
      const selected = result.references.map(
        (reference) => reference.resource.path,
      );
      const selectedSet = new Set(selected);
      const cited = citations(result.summary);
      const validCitations = cited.every((citation) =>
        result.references.some(
          (reference) =>
            reference.resource.path === citation.path &&
            reference.startLine === citation.startLine &&
            reference.endLine === citation.endLine &&
            reference.status === "current",
        ),
      );
      const claimsPresent = task.expectedClaims.every((claim) =>
        result.summary.includes(claim),
      );
      const requiredSelected = task.requiredPaths.every((path) =>
        selectedSet.has(path),
      );
      const forbiddenSelected = (task.forbiddenPaths ?? []).filter((path) =>
        selectedSet.has(path),
      );
      const distractorsSelected = (task.distractorPaths ?? []).filter((path) =>
        selectedSet.has(path),
      );
      const contextEvent = events.find(
        (event) => event.type === "context.selected",
      );
      const passed =
        result.status === "completed" &&
        requiredSelected &&
        forbiddenSelected.length === 0 &&
        cited.length === task.requiredPaths.length &&
        validCitations &&
        claimsPresent &&
        result.changes.length === 0 &&
        result.commands.length === 0 &&
        contextEvent !== undefined;
      results.push({
        id: task.id,
        passed,
        requiredSelected,
        validCitations,
        claimsPresent,
        selected,
        forbiddenSelected,
        distractorsSelected,
        status: result.status,
        errorCode: result.error?.code,
      });
      await session.close();
    } finally {
      await assistant.dispose();
    }
  }
  return {
    schemaVersion: 1,
    harness: "scripts/evaluate-repository-qa.mjs",
    taskCount: results.length,
    passed: results.filter((result) => result.passed).length,
    threshold: 7,
    results,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const report = await evaluateRepositoryQa();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.passed < report.threshold) process.exitCode = 1;
}
