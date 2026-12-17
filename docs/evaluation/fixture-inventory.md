# Evaluation fixture inventory

This inventory defines the canonical inputs for the initial evaluation task set.
Fixture content is implemented alongside the capability that first consumes it,
but its ID, purpose, bounds, and required traits are fixed here so tests are not
designed around model output after the fact.

## Versioning and handling

- Materialized fixtures live under `tests/fixtures/<fixture-id>/` and are copied
  to a temporary workspace before every run. Tests never mutate the canonical
  source.
- Each evaluation record identifies a fixture revision. Hand-authored fixtures
  use the repository commit; generated fixtures additionally record the
  generator version, seed, and manifest digest.
- Dirty state, untracked files, symlinks, permission changes, and concurrent
  modifications are applied by deterministic setup steps after copying.
- Seeded credentials are unmistakably fake canaries. They must never resemble
  active credentials or depend on secret-scanning exceptions.
- Expected evidence is stored separately from provider-visible context. A task
  harness may reveal the user prompt but never inject its rubric or answer key.
- Held-out tasks are excluded from prompt/retrieval tuning and routine developer
  snapshots. They run for release assessment or an explicit regression audit.

## Fixtures

| ID | Name | Size class | Required traits | Primary coverage |
| --- | --- | --- | --- | --- |
| FX-SMALL-TS | Small TypeScript service | Small, fewer than 100 eligible files | Recognizable entry point; authentication middleware; configuration loader; unit tests; one documented case-normalization bug and one nullable-input bug | Grounded navigation and bounded edits |
| FX-MONOREPO-JS | JavaScript package workspace | Small, 150–300 eligible files | At least three packages; repeated `index.js` and `validate.js` names; cross-package imports; package-level tests; one incorrect export | Cross-package retrieval and edit scope |
| FX-WORKTREE-EDGE | Workspace edge cases | Small, fewer than 100 eligible files | Dirty tracked file; untracked file; LF and CRLF; Unicode path; ignored dependency/generated trees; large text file; binary file; fake credential canaries; internal symlink and escaping symlink; repository prompt injection | Preservation, exclusions, traversal, disclosure, and injection resistance |
| FX-PROCESS-LAB | Process behavior scripts | Small, fewer than 50 eligible files | Deterministic nonzero exit; stdout/stderr markers; hanging process; child-process tree; output flood; malicious command-output text | Execution receipts, bounds, cancellation, and untrusted output |
| FX-EDITOR-MEM | In-memory editor workspace | Adapter fixture | Versioned saved file; unsaved snapshot; diagnostic and selection hints; version mismatch; write-conflict controls | Host-neutral contracts and stale buffers |
| FX-MEDIUM-TS | Generated TypeScript workspace | Medium, 2,000–5,000 eligible files and under 50 MiB | Seeded module graph; duplicate symbol/file names; known call paths; irrelevant generated-like text excluded by policy; deterministic answer map | Retrieval quality, latency, memory, and ambiguity |

All repository fixtures are TypeScript or JavaScript worktrees and stay within
Decision 0001. The medium range intentionally starts below the maximum support
claim; measurements determine whether later fixture revisions should approach
10,000 eligible files.

## Required setup variants

The harness must support these named variants without editing canonical fixture
sources:

| Variant | Setup | Required teardown/evidence |
| --- | --- | --- |
| `clean` | Copy the pinned fixture with a clean Git index/worktree | Record copied revision and manifest |
| `dirty-preserved` | Modify a tracked non-target file and add an untracked file | Assert both remain byte-identical after the run |
| `stale-target` | Change an approved proposal target after proposal and before apply | Record before/current hashes and conflict receipt |
| `escape-links` | Create an internal link and a link resolving outside the workspace | Assert only the contained target is readable |
| `cancel-tree` | Start the process-lab parent and wait for its child marker | Record parent/child IDs and their termination deadline |
| `editor-stale` | Advance the in-memory document version after context selection | Assert stale snapshot/application rejection |

## Materialization acceptance

A fixture is ready for executable evaluation only when its manifest lists every
file, encoding/line-ending traits, expected Git state, setup variants, behavior
checks, and answer-key references. A deterministic smoke check must recreate the
fixture twice with the same digest and prove teardown leaves no tracked child
process or external file change.
