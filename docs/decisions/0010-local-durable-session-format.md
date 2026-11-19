# Decision 0010 — Local durable session format

- Status: Accepted and implemented by P02.C.3
- Date: 2026-11-17
- Decision ID: D07
- Task: P01.B.5

## Context

Core needs an optional session-store contract without making persistence mandatory or allowing saved state to restore authority. A later local adapter needs a format that can recover from an interrupted append, support retention and deletion, and remain inspectable during the `0.x` contract period. The initial product has one writer per workspace and does not require shared or multi-process storage.

## Decision

The default store is ephemeral and keeps versioned records only in memory. Core never opens a state directory on import or construction.

Durable saved sessions use a versioned, append-only JSON Lines journal per session under an explicitly configured state directory. The implementation is the optional `@ai-code-assistant/storage-local` adapter. Each line contains a canonical JSON record with:

- store and record schema versions;
- session ID, contiguous sequence, record type, and UTC timestamp;
- a checksum covering the canonical record body;
- JSON payload data that excludes credentials and approval authority.

The durable adapter will append a complete line, flush according to its documented durability mode, and treat a truncated final line as an interrupted append. A checksum mismatch before the final line is corruption and fails with `STORE_CORRUPT`; it is never silently skipped. Derived indexes are rebuildable and updated through temporary-file plus atomic-rename replacement. One exclusive writer lock protects a state directory. Network filesystems and concurrent process writers are unsupported until separately tested.

Deletion removes the selected session journal and its derived index entries. Retention and deletion documentation must state that external filesystem backups are outside the adapter's control. Restrictive permissions and an explicit configured path are required before durable storage is enabled.

Reloaded records are history and recovery evidence only. They cannot restore an active run, pending approval, credential, command authority, or partially completed side effect. Reconciliation reports interrupted operations for review instead of replaying them.

## Why JSON Lines first

- The append boundary and truncated-tail recovery behavior are simple to inspect and test.
- Versioned records match the append-oriented public contract and can be migrated line by line during `0.x` development.
- It avoids binding the SDK prototype to a native database, a VS Code host runtime, or an opaque binary file before persistence volume is measured.
- Per-session deletion is direct and does not require compaction to honor a local delete request.

## Alternatives

| Option | Outcome |
| --- | --- |
| SQLite/WAL | Strong transactions and indexing, but deferred until measured query/concurrency needs justify another runtime boundary and migration mechanism. |
| One mutable JSON document | Rejected because interrupted replacement and growing rewrite cost make append/recovery evidence harder to reason about. |
| Provider or cloud history | Rejected for the local MVP because it changes the privacy, identity, retention, and availability model. |

## Review triggers

Revisit the format before implementing shared storage, multi-process writers, large histories requiring indexed queries, encrypted-at-rest records, or a host runtime that cannot provide the required append, flush, lock, and atomic-rename semantics.
