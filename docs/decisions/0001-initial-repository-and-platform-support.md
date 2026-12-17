# Decision 0001 — Initial repository and platform support

- Status: Accepted for MVP evaluation
- Date: 2026-11-16
- Decision IDs: D04, D05
- Task: P00.A.2

## Context

The first release needs a narrow, reproducible support claim for repository
fixtures, filesystem behavior, process cancellation, and packaging. Supporting
every language, operating system, and repository size before measuring the
baseline would make failures difficult to classify.

## Decision

### Repository languages

The MVP's evaluated code languages are TypeScript and JavaScript, including
`.ts`, `.tsx`, `.js`, `.jsx`, `.mts`, `.cts`, `.mjs`, and `.cjs`. JSON, Markdown,
YAML, and common text configuration files may be selected as supporting context
and edited as plain text when a task explicitly requires them. Generated
artifacts and dependency directories remain excluded.

The assistant may read other UTF-8 text formats under policy, but correctness is
not claimed for language-specific navigation or edits outside the evaluated
set. Retrieval begins with path discovery and lexical search, so no compiler or
language server is required for repository Q&A.

### Repository shape and size

The supported workspace is one local Git worktree, including a multi-package
repository within that worktree. The initial evaluation range is:

| Class | Eligible text files | Eligible text bytes | Purpose |
| --- | ---: | ---: | --- |
| Small | 1–500 | Up to 10 MiB | Acceptance and integration fixtures |
| Medium | 501–10,000 | Up to 100 MiB | Retrieval, latency, and memory evaluation |

An eligible file is a policy-permitted, non-generated text file after ignore and
explicit exclusion rules are applied. Individual files larger than 1 MiB are
excluded from model context by default and reported as skipped. These are
support and evaluation bounds, not an instruction to send an entire repository
to a provider; per-run byte, file, token, and time budgets remain mandatory.

Dirty worktrees and untracked files are supported and must be preserved.
Symlinks are never followed outside the canonical workspace. Nested Git
repositories and submodule contents are separate workspaces and are not
traversed automatically.

### Operating systems

Ubuntu 24.04 LTS on x86-64 is the first fully verified development, packaging,
filesystem, and command-execution target. The design must remain portable, and
macOS compatibility may be exercised during development, but neither macOS nor
Windows is part of the MVP support claim until its Phase 05 installation,
filesystem, patch, and process-lifecycle suite passes.

Containerized Linux may run read-only and editing workflows when workspace
semantics match the verified target. Execution isolation is supported only when
the Phase 00.C adapter can enforce and report its promised capabilities; merely
running inside a container does not establish those guarantees.

### Expected developer environment

- A local Git worktree with normal user read/write access.
- A supported JavaScript runtime and package tool, with exact versions selected
  by P00.B.1 rather than assumed by this decision.
- UTF-8 source text; existing LF or CRLF endings must be preserved by edits.
- A POSIX process environment on the verified Linux target.
- Provider credentials supplied by the host only for explicit live-provider
  checks; ordinary CI and acceptance cases use a deterministic fake provider.
- Network access is optional for local deterministic checks and explicit for
  provider or package-distribution operations.

## Explicitly unsupported in the MVP

- Correctness claims for language-specific analysis outside TypeScript and
  JavaScript, including compiled binary formats and notebooks.
- Repositories above 10,000 eligible files or 100 MiB of eligible text.
- Binary edits, non-UTF-8 edits, files above the default 1 MiB limit, and
  generated or ignored content unless a future policy explicitly enables it.
- Multi-worktree or multi-repository changes, automatic submodule traversal,
  remote repositories, and concurrent writers.
- Windows path/process semantics and any OS or CPU architecture that has not
  passed the Phase 05 platform suite.
- Browser-only execution, unattended/background operation, and claims of
  sandboxed command execution before the isolation decision is implemented.

Unsupported input must produce a structured limitation or capability error. It
must not silently weaken exclusions, isolation, encoding, or size limits.

## Consequences

The fixture inventory must contain small and medium TypeScript/JavaScript
repositories, a multi-package layout, mixed line endings, Unicode paths, and the
security cases defined by the plan. Platform-specific code remains behind
workspace and executor adapters. Documentation must distinguish the verified
Linux target from unverified portability goals.

## Review triggers

Review this decision when evaluation data supports a larger bound, a customer
requires another language or platform, the runtime selection cannot support the
verified OS, or Phase 05 adds a platform to the passing release matrix.
