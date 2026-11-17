import assert from "node:assert/strict";
import test from "node:test";

import {
  findBoundaryViolations,
  loadBoundaryInputs,
} from "../scripts/dependency-boundaries.mjs";

const rootUrl = new URL("../", import.meta.url);

test("current workspace respects package dependency direction", async () => {
  const violations = findBoundaryViolations(await loadBoundaryInputs(rootUrl));
  assert.deepEqual(violations, []);
});

test("core imports from hosts and provider SDKs are rejected", () => {
  const packageInputs = [
    {
      name: "@ai-code-assistant/core",
      manifest: {},
      allowedWorkspaceDependencies: [],
      sources: [
        {
          path: "src/forbidden.ts",
          content: [
            'import "@ai-code-assistant/cli";',
            'import type { VendorResponse } from "@google/genai";',
          ].join("\n"),
        },
      ],
    },
    {
      name: "@ai-code-assistant/cli",
      manifest: {},
      allowedWorkspaceDependencies: ["@ai-code-assistant/core"],
      sources: [],
    },
  ];

  assert.deepEqual(findBoundaryViolations(packageInputs), [
    "@ai-code-assistant/core:src/forbidden.ts must not import @ai-code-assistant/cli",
    "@ai-code-assistant/core:src/forbidden.ts must not import external package @google/genai",
  ]);
});
