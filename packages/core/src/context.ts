import { SdkError } from "./errors.js";
import type {
  ContextSelectionLimits,
  ContextOmission,
  ContextReference,
  ContextSelectionRequest,
  ContextSelectionResult,
  HostContextHint,
  SelectedContextSnippet,
  WorkspaceFileEntry,
} from "./types.js";

const DEFAULT_LIMITS: ContextSelectionLimits = {
  maxDiscoveredEntries: 2_000,
  maxSearchTerms: 6,
  maxSearchResultsPerTerm: 24,
  maxSnippets: 12,
  maxSnippetLines: 16,
  maxPromptCharacters: 32_000,
  maxBytes: 48_000,
  maxEstimatedTokens: 12_000,
};

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "do",
  "belongs",
  "explain",
  "find",
  "for",
  "from",
  "how",
  "in",
  "is",
  "it",
  "locate",
  "of",
  "on",
  "or",
  "summarize",
  "the",
  "that",
  "this",
  "to",
  "trace",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "with",
]);

interface Candidate {
  entry: WorkspaceFileEntry;
  line: number;
  score: number;
  origin: SelectedContextSnippet["origin"];
}

function positiveInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new SdkError("INVALID_INPUT", `${name} must be a positive integer.`);
  }
  return value;
}

function resolveLimits(
  input: Partial<ContextSelectionLimits> | undefined,
): ContextSelectionLimits {
  const limits = { ...DEFAULT_LIMITS, ...input };
  for (const [name, value] of Object.entries(limits))
    positiveInteger(value, name);
  return limits;
}

function queryTerms(query: string, maximum: number): readonly string[] {
  const terms = (query.toLowerCase().match(/[a-z0-9_$.-]{2,}/g) ?? [])
    .map((term) => term.replace(/^[._$-]+|[._$-]+$/g, ""))
    .filter((term) => term.length >= 2 && !STOP_WORDS.has(term));
  const expanded = new Set(terms);
  if (
    terms.some((term) =>
      /^(?:exclude|excluded|excludes|excluding|exclusion|exclusions)$/.test(
        term,
      ),
    )
  ) {
    expanded.add(".gitignore");
  }
  return [...expanded].slice(0, maximum);
}

function pathScore(path: string, terms: readonly string[]): number {
  const lowered = path.toLowerCase();
  return terms.reduce(
    (score, term) => score + (lowered.includes(term) ? 3 : 0),
    0,
  );
}

function candidateKey(candidate: Candidate): string {
  return `${candidate.entry.resource.path}:${candidate.line}`;
}

function formatSnippet(snippet: SelectedContextSnippet): string {
  const numbered = snippet.lines
    .map((line, index) => `${snippet.startLine + index}: ${line}`)
    .join("\n");
  const trust = snippet.untrusted ? "; trust=untrusted-host-snapshot" : "";
  return `[${snippet.resource.path}:${snippet.startLine}-${snippet.endLine}; origin=${snippet.origin}${trust}]\n${numbered}`;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function estimatedTokens(value: string): number {
  return Math.ceil(byteLength(value) / 4);
}

function budgetReason(
  prompt: string,
  limits: ContextSelectionLimits,
  query: string,
): ContextOmission["reason"] | undefined {
  if (prompt.length > limits.maxPromptCharacters) return "prompt-characters";
  if (byteLength(prompt) > limits.maxBytes) return "byte-budget";
  if (estimatedTokens(`${query}\n\n${prompt}`) > limits.maxEstimatedTokens)
    return "token-budget";
  return undefined;
}

function validateHint(hint: HostContextHint, workspaceId: string): void {
  if (hint.resource.workspaceId !== workspaceId) {
    throw new SdkError(
      "INVALID_INPUT",
      "A context hint belongs to a different workspace.",
    );
  }
  if (hint.startLine !== undefined)
    positiveInteger(hint.startLine, "hint.startLine");
  if (hint.endLine !== undefined) positiveInteger(hint.endLine, "hint.endLine");
  if (
    hint.startLine !== undefined &&
    hint.endLine !== undefined &&
    hint.endLine < hint.startLine
  ) {
    throw new SdkError(
      "INVALID_INPUT",
      "A context hint endLine must not precede startLine.",
    );
  }
  if (hint.snapshot?.version.trim().length === 0) {
    throw new SdkError(
      "INVALID_INPUT",
      "A host snapshot version must not be empty.",
    );
  }
}

export async function selectWorkspaceContext(
  request: ContextSelectionRequest,
): Promise<ContextSelectionResult> {
  const query = request.query.trim();
  if (query.length === 0)
    throw new SdkError("INVALID_INPUT", "Context query must not be empty.");

  const limits = resolveLimits(request.limits);
  const capabilities = await request.workspace.capabilities(
    request.workspaceId,
  );
  if (
    !capabilities.list ||
    !capabilities.search ||
    !capabilities.read ||
    !request.workspace.list ||
    !request.workspace.search ||
    !request.workspace.read
  ) {
    throw new SdkError(
      "UNSUPPORTED_CAPABILITY",
      "Context selection requires workspace list, search, and read capabilities.",
    );
  }

  const discovery = await request.workspace.list({
    maxEntries: limits.maxDiscoveredEntries,
  });
  const eligibleFiles = discovery.entries.filter(
    (entry) => entry.kind === "file" && entry.eligible,
  );
  const filesByPath = new Map(
    eligibleFiles.map((entry) => [entry.resource.path, entry]),
  );
  const terms = queryTerms(query, limits.maxSearchTerms);
  const candidates = new Map<string, Candidate>();
  const snippets: SelectedContextSnippet[] = [];
  const seenRanges = new Set<string>();
  let truncated = discovery.truncated;
  const omissions: ContextOmission[] = [];

  for (const hint of request.hints ?? []) {
    validateHint(hint, request.workspaceId);
    const requestedStart = hint.startLine ?? 1;
    let snippet: SelectedContextSnippet;
    if (hint.snapshot) {
      const allLines = hint.snapshot.text.split("\n");
      if (requestedStart > allLines.length) {
        throw new SdkError(
          "INVALID_INPUT",
          "A context hint starts beyond its snapshot.",
        );
      }
      const requestedEnd =
        hint.endLine ??
        Math.min(allLines.length, requestedStart + limits.maxSnippetLines - 1);
      const endLine = Math.min(requestedEnd, allLines.length);
      snippet = {
        schemaVersion: 1,
        resource: hint.resource,
        version: {
          kind: "host-snapshot",
          value: hint.snapshot.version,
          ...(hint.snapshot.baseVersion === undefined
            ? {}
            : { baseVersion: hint.snapshot.baseVersion }),
        },
        startLine: requestedStart,
        endLine,
        lines: allLines.slice(requestedStart - 1, endLine),
        origin: `host-${hint.origin}`,
        untrusted: true,
        score: 100,
      };
    } else {
      const read = await request.workspace.read({
        resource: hint.resource,
        startLine: requestedStart,
        endLine: hint.endLine ?? requestedStart + limits.maxSnippetLines - 1,
      });
      snippet = {
        schemaVersion: 1,
        resource: read.resource,
        version: { kind: "workspace", value: read.version },
        startLine: read.startLine,
        endLine: read.endLine,
        lines: read.lines,
        origin: `host-${hint.origin}`,
        untrusted: false,
        score: 100,
      };
    }
    const rangeKey = `${snippet.resource.path}:${snippet.startLine}-${snippet.endLine}`;
    if (seenRanges.has(rangeKey)) continue;
    const formatted = formatSnippet(snippet);
    if (snippets.length >= limits.maxSnippets) {
      throw new SdkError(
        "CONTEXT_LIMIT_EXCEEDED",
        "Host context hints exceed the configured snippet count.",
        { details: { limit: limits.maxSnippets } },
      );
    }
    const prospectivePrompt = [...snippets.map(formatSnippet), formatted].join(
      "\n\n",
    );
    const reason = budgetReason(prospectivePrompt, limits, query);
    if (reason) {
      throw new SdkError(
        "CONTEXT_LIMIT_EXCEEDED",
        `Host context hint exceeds the configured ${reason}.`,
        {
          userAction:
            "Narrow the selected range or increase the context budget.",
          details: { path: snippet.resource.path, reason },
        },
      );
    }
    snippets.push(snippet);
    seenRanges.add(rangeKey);
  }

  for (const term of terms) {
    const result = await request.workspace.search({
      query: term,
      maxResults: limits.maxSearchResultsPerTerm,
    });
    for (const match of result.matches) {
      const entry = filesByPath.get(match.resource.path);
      if (!entry) continue;
      const candidate: Candidate = {
        entry,
        line: match.line,
        score: 10 + pathScore(match.resource.path, terms),
        origin: "lexical-search",
      };
      const key = candidateKey(candidate);
      const existing = candidates.get(key);
      if (!existing || candidate.score > existing.score)
        candidates.set(key, candidate);
    }
  }

  for (const entry of eligibleFiles) {
    const score = pathScore(entry.resource.path, terms);
    if (score === 0) continue;
    const candidate: Candidate = {
      entry,
      line: 1,
      score,
      origin: "path-discovery",
    };
    const key = candidateKey(candidate);
    if (!candidates.has(key)) candidates.set(key, candidate);
  }

  const ranked = [...candidates.values()].sort(
    (left, right) =>
      right.score - left.score ||
      left.entry.resource.path.localeCompare(right.entry.resource.path) ||
      left.line - right.line,
  );
  truncated ||= ranked.length + snippets.length > limits.maxSnippets;

  for (const candidate of ranked) {
    if (snippets.length >= limits.maxSnippets) break;
    const before = Math.floor((limits.maxSnippetLines - 1) / 2);
    const startLine = Math.max(1, candidate.line - before);
    const endLine = startLine + limits.maxSnippetLines - 1;
    const rangeKey = `${candidate.entry.resource.path}:${startLine}-${endLine}`;
    if (seenRanges.has(rangeKey)) continue;

    const read = await request.workspace.read({
      resource: candidate.entry.resource,
      startLine,
      endLine,
    });
    const snippet: SelectedContextSnippet = {
      schemaVersion: 1,
      resource: read.resource,
      version: { kind: "workspace", value: read.version },
      startLine: read.startLine,
      endLine: read.endLine,
      lines: read.lines,
      origin: candidate.origin,
      untrusted: false,
      score: candidate.score,
    };
    const formatted = formatSnippet(snippet);
    const prospectivePrompt = [...snippets.map(formatSnippet), formatted].join(
      "\n\n",
    );
    const reason = budgetReason(prospectivePrompt, limits, query);
    if (reason) {
      truncated = true;
      omissions.push({ resource: snippet.resource, reason });
      continue;
    }
    seenRanges.add(rangeKey);
    snippets.push(snippet);
  }

  if (snippets.length === 0 && omissions.length > 0) {
    throw new SdkError(
      "CONTEXT_LIMIT_EXCEEDED",
      "Relevant context was found but none fits the configured context budget.",
      {
        userAction: "Increase the context budget or ask a narrower question.",
      },
    );
  }
  if (snippets.length === 0) {
    throw new SdkError(
      "CONTEXT_NOT_FOUND",
      "No relevant readable workspace context was found.",
      {
        userAction: "Use a more specific question or provide a context hint.",
      },
    );
  }

  const prompt = snippets.map(formatSnippet).join("\n\n");
  const inputForEstimate = `${query}\n\n${prompt}`;
  return {
    schemaVersion: 1,
    query,
    snippets,
    prompt,
    truncated,
    budget: {
      bytes: byteLength(prompt),
      estimatedTokens: estimatedTokens(inputForEstimate),
      maxBytes: limits.maxBytes,
      maxEstimatedTokens: limits.maxEstimatedTokens,
    },
    omissions,
    references: snippets.map((snippet) => ({
      schemaVersion: 1,
      resource: snippet.resource,
      startLine: snippet.startLine,
      endLine: snippet.endLine,
      origin: snippet.origin,
      version: snippet.version,
      status:
        snippet.version.kind === "workspace" ||
        snippet.version.baseVersion !== undefined
          ? "current"
          : "unverifiable",
    })),
  };
}

export async function revalidateContextReferences(
  references: readonly ContextReference[],
  workspace: ContextSelectionRequest["workspace"],
): Promise<readonly ContextReference[]> {
  if (!workspace.read) {
    return references.map((reference) => ({
      ...reference,
      status: "unverifiable",
    }));
  }

  return Promise.all(
    references.map(async (reference): Promise<ContextReference> => {
      const expected =
        reference.version.kind === "workspace"
          ? reference.version.value
          : reference.version.baseVersion;
      if (!expected) return { ...reference, status: "unverifiable" };
      try {
        const current = await workspace.read?.({
          resource: reference.resource,
          startLine: reference.startLine,
          endLine: reference.endLine,
        });
        if (!current) return { ...reference, status: "unverifiable" };
        return {
          ...reference,
          status:
            current.version.value === expected.value ? "current" : "stale",
        };
      } catch {
        return { ...reference, status: "stale" };
      }
    }),
  );
}
