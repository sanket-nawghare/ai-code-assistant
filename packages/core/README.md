# `@ai-code-assistant/core`

Host-neutral public SDK contracts and lifecycle implementation. Consumers use only the package root export; source and internal modules are not compatibility surfaces.

Repository-aware runs opt in with `context: {}` on `Session.start`. Hosts may add
workspace-relative hints or versioned snapshots without editor-specific URI types.
Selection is bounded before provider invocation, snapshot origins remain visible and
untrusted, and terminal results contain versioned file/range references. Providers may
request only the advertised list, search, and read tools; their schemas, capabilities,
and run budgets are checked by core.
