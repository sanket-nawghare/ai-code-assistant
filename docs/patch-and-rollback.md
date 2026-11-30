# Patch triage and rollback

## Triage

1. Stop rollout for any unapproved effect, workspace escape, secret disclosure,
   false terminal claim, corrupt receipt/store, or process that survives bounded
   cancellation. Treat these as release-blocking security/correctness incidents.
2. Record the package versions, safe error code, OS/Node versions, artifact
   hashes, sanitized event/result stream, and minimal fixture. Never collect
   credentials or unrelated source.
3. Reproduce with deterministic adapters. Add the smallest failing test at the
   adapter/core boundary and identify whether existing session data or an
   interrupted filesystem effect is involved.
4. Use a patch release only for backward-compatible fixes. A contract or schema
   break during `0.x` requires a minor release and migration/review evidence.
5. Rerun the complete release gate, clean packed install, supported runtime
   matrix, and affected live gate before publishing a replacement channel.

## Rollback

The internal release builder refuses to overwrite a non-empty release
directory. Retain each `.release/<version>` directory, its manifest, and
`SHA256SUMS`; verify hashes before rollback. Stop new sessions, preserve the
current session directory and worktree, then install all six packages from one
previous fixed release as a group. Mixed package versions are unsupported.

Before downgrading, inspect the stored `schemaVersion` values. Version 0.1.0
supports session schema 1 only and performs no migration. If any record uses a
newer schema, archive the current store and configure a new/separate session
directory for the older release. Never edit version numbers, discard an
interrupted journal, or let a downgrade reinterpret approval authority.

After rollback, run a read-only smoke test, reconcile any interrupted session or
workspace journal without replay, and verify that no process/effect remains
active. Resume editing/execution only after the rollback candidate passes its
original manifest checks and current safety gates.

If a bad artifact reached a registry, deprecate it with the incident/migration
notice and publish a fixed version; do not unpublish unless registry policy and
security review explicitly require it. Public registry actions remain manual
and separately authorized.
