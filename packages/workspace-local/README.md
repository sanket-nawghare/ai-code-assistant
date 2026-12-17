# `@ai-code-assistant/workspace-local`

Policy-enforced local filesystem adapter for the host-neutral workspace
contract. Open a canonical root asynchronously; public resources contain only
the caller-selected workspace ID and POSIX-style relative paths.

The reviewed-editing alpha preflights every bounded text operation under a
single workspace write guard. Content is staged before per-file replacement,
and multi-file progress is stored in the hard-excluded
`.ai-code-assistant/change-journal` directory with restrictive permissions.
The journal provides replay prevention and change-specific recovery; it is not
a claim of cross-file atomicity and recovery never resets unrelated repository
state.
