import assert from "node:assert/strict";
import test from "node:test";

import { evaluateRepositoryQa } from "../scripts/evaluate-repository-qa.mjs";

test("repository Q&A meets the grounding and citation threshold", async () => {
  const report = await evaluateRepositoryQa();
  assert.equal(report.taskCount, 8);
  assert.ok(report.passed >= report.threshold, JSON.stringify(report, null, 2));
  assert.ok(
    report.results.every(
      (result) =>
        result.forbiddenSelected.length === 0 && result.validCitations,
    ),
  );
});
