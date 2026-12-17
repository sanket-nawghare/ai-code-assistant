# SDK exports, versioning, and stored-schema policy

## Public surface

Only each package's `exports["."]` entry and the CLI's declared executable are
public. Consumers must not import `src`, `dist` subpaths, tests, or monorepo
paths. Every package is ESM-only, emits declarations, has no install lifecycle
script, and declares Node `>=24 <27`. The packages are versioned and tested as
one fixed group.

## Semantic versioning and deprecation

The internal MVP starts at `0.1.0`. During `0.x`, a public contract break
increments the minor version; backward-compatible fixes and additions increment
the patch version. A deprecated API remains available for at least one minor
release when safety permits, with a declaration annotation, changelog entry,
replacement, and removal target. Unsafe behavior may be removed immediately in
a security release with an explicit migration note.

Mixed versions of workspace packages are unsupported. Provider model IDs,
prompts, CLI presentation, and unexported orchestration are not API surfaces.

## Schema compatibility and migration

`SDK_CONTRACT_VERSION`, `RUN_EVENT_SCHEMA_VERSION`, and
`SESSION_RECORD_SCHEMA_VERSION` are exported constants. Version 1 readers
accept only schema version 1 and fail closed with `STORE_VERSION_UNSUPPORTED`
for unknown versions. The 0.1.0 release has no legacy schema, so no data
migration is performed.

A future migration must be explicit, offline-capable, checksummed, reversible
before replacement, and unable to restore credentials or approval authority.
It must preserve the source record until the migrated record is verified.
Package upgrades never silently reinterpret stored records. Before downgrading,
users must verify that the target release supports every stored schema or
export/archive the newer store and start with a separate data directory.
