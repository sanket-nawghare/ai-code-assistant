# `@ai-code-assistant/core`

Host-neutral public SDK contracts and lifecycle implementation. Consumers use only the package root export; source and internal modules are not compatibility surfaces.

Repository-aware runs opt in with `context: {}` on `Session.start`. Hosts may add
workspace-relative hints or versioned snapshots without editor-specific URI types.
Selection is bounded before provider invocation, snapshot origins remain visible and
untrusted, and terminal results contain versioned file/range references. Providers may
request only the advertised list, search, and read tools; their schemas, capabilities,
and run budgets are checked by core.

Reviewed editing runs add `editing: { mode: "preview" | "apply" }`. Core emits
the immutable `patch.proposed` payload before a proposal-bound approval request;
apply mode delegates the approved proposal to the workspace and returns exact
per-operation receipts. Recovery runs pass one reconciled recovery reference and
emit their own write approval before `patch.recovered`. Change results distinguish
`proposed`, `applied`, `denied`, `conflicted`, `partial`, and `recovered` outcomes;
execution-based validation is explicitly `not-run` in this phase.

See the repository's `docs/sdk-guide.md` and executable `examples/embedded-host`
for construction, lifecycle, events, asynchronous approvals, cancellation,
typed errors, custom adapters, ownership, and disposal.
The same example exports `runEditorSnapshotExample`, which passes an unsaved,
versioned open-document snapshot and resolves proposal approval asynchronously.
