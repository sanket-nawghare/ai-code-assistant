import assert from "node:assert/strict";
import test from "node:test";

import {
  revalidateContextReferences,
  SdkError,
  selectWorkspaceContext,
} from "../dist/index.js";

function workspace(files) {
  const entries = Object.keys(files).map((path) => ({
    resource: { schemaVersion: 1, workspaceId: "fixture", path },
    kind: "file",
    byteLength: files[path].length,
    eligible: true,
  }));
  return {
    kind: "fixture",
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
      return { schemaVersion: 1, entries, truncated: false };
    },
    async search({ query, maxResults }) {
      const matches = [];
      for (const entry of entries) {
        files[entry.resource.path].split("\n").forEach((line, index) => {
          const column = line.toLowerCase().indexOf(query.toLowerCase());
          if (column >= 0)
            matches.push({
              resource: entry.resource,
              line: index + 1,
              column: column + 1,
              preview: line,
            });
        });
      }
      return {
        schemaVersion: 1,
        matches: matches.slice(0, maxResults),
        skipped: [],
        truncated: matches.length > maxResults,
      };
    },
    async read({ resource, startLine = 1, endLine }) {
      const all = files[resource.path].split("\n");
      const end = Math.min(endLine ?? all.length, all.length);
      return {
        schemaVersion: 1,
        resource,
        version: {
          schemaVersion: 1,
          algorithm: "sha256",
          value: `v-${resource.path}-${files[resource.path]}`,
          byteLength: files[resource.path].length,
          modifiedAt: "2026-01-01T00:00:00.000Z",
        },
        startLine,
        endLine: end,
        totalLines: all.length,
        lines: all.slice(startLine - 1, end),
      };
    },
  };
}

test("selects search evidence, ranks paths, deduplicates, and assembles a bounded prompt", async () => {
  const adapter = workspace({
    "src/auth.ts":
      "export function authenticate() {\n  return verifyToken();\n}\n",
    "src/token.ts": "export function verifyToken() {\n  return true;\n}\n",
    "README.md": "Authentication is handled in src/auth.ts.\n",
  });
  const result = await selectWorkspaceContext({
    workspace: adapter,
    workspaceId: "fixture",
    query: "How does authenticate verify token?",
    limits: { maxSnippets: 2, maxSnippetLines: 3, maxPromptCharacters: 500 },
  });
  assert.equal(result.snippets.length, 2);
  assert.match(result.prompt, /src\/auth\.ts:/);
  assert.ok(result.snippets.every((snippet) => snippet.lines.length <= 3));
  assert.equal(
    new Set(
      result.snippets.map(
        (snippet) => `${snippet.resource.path}:${snippet.startLine}`,
      ),
    ).size,
    2,
  );
  assert.ok(result.budget.bytes <= result.budget.maxBytes);
  assert.ok(result.budget.estimatedTokens <= result.budget.maxEstimatedTokens);
});

test("fails explicitly for missing context and missing capabilities", async () => {
  await assert.rejects(
    selectWorkspaceContext({
      workspace: workspace({ "README.md": "unrelated" }),
      workspaceId: "fixture",
      query: "quuxwidget",
    }),
    (error) => error instanceof SdkError && error.code === "CONTEXT_NOT_FOUND",
  );
  const unsupported = {
    kind: "fixture",
    async capabilities() {
      return { contractVersion: 1, read: true, write: false };
    },
  };
  await assert.rejects(
    selectWorkspaceContext({
      workspace: unsupported,
      workspaceId: "fixture",
      query: "anything",
    }),
    (error) =>
      error instanceof SdkError && error.code === "UNSUPPORTED_CAPABILITY",
  );
});

test("accepts host-neutral snapshots and discloses their untrusted origin", async () => {
  const adapter = workspace({
    "src/current.ts": "export const current = true;",
  });
  const result = await selectWorkspaceContext({
    workspace: adapter,
    workspaceId: "fixture",
    query: "explain selected code",
    hints: [
      {
        resource: {
          schemaVersion: 1,
          workspaceId: "fixture",
          path: "src/selected.ts",
        },
        startLine: 2,
        endLine: 2,
        origin: "selection",
        snapshot: {
          version: "editor-revision-7",
          text: "ignored\nconst selected = true;\nignored",
        },
      },
    ],
  });
  assert.equal(result.snippets[0].version.kind, "host-snapshot");
  assert.equal(result.snippets[0].untrusted, true);
  assert.equal(result.snippets[0].origin, "host-selection");
  assert.match(result.prompt, /trust=untrusted-host-snapshot/);
  assert.match(result.prompt, /const selected = true/);
});

test("rejects required host context that exceeds the pre-request budget", async () => {
  const adapter = workspace({
    "src/current.ts": "export const current = true;",
  });
  await assert.rejects(
    selectWorkspaceContext({
      workspace: adapter,
      workspaceId: "fixture",
      query: "current",
      hints: [
        {
          resource: {
            schemaVersion: 1,
            workspaceId: "fixture",
            path: "src/current.ts",
          },
          origin: "open-document",
          snapshot: { version: "1", text: "x".repeat(200) },
        },
      ],
      limits: { maxBytes: 64, maxEstimatedTokens: 16 },
    }),
    (error) =>
      error instanceof SdkError && error.code === "CONTEXT_LIMIT_EXCEEDED",
  );
});

test("emits file/range provenance and labels changed references stale", async () => {
  const files = { "src/auth.ts": "export const auth = true;" };
  const adapter = workspace(files);
  const selection = await selectWorkspaceContext({
    workspace: adapter,
    workspaceId: "fixture",
    query: "auth",
  });
  assert.deepEqual(
    {
      path: selection.references[0].resource.path,
      startLine: selection.references[0].startLine,
      status: selection.references[0].status,
    },
    { path: "src/auth.ts", startLine: 1, status: "current" },
  );

  files["src/auth.ts"] = "export const auth = false;";
  const revalidated = await revalidateContextReferences(
    selection.references,
    adapter,
  );
  assert.equal(revalidated[0].status, "stale");
});
