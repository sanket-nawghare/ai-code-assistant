# Troubleshooting

## Configuration or authentication

- `GEMINI_API_KEY is required`: add the key to the process environment or a
  permission-restricted `.env`; do not paste it into a prompt or CLI argument.
- Authentication exit 3: verify the key and AI Studio project access. Provider
  exit 4 indicates a provider/service failure; retry only after reading the
  structured error and `Retry-After` advice.
- Unsupported provider: 0.1.0 installs only the `gemini` wrapper.

## Repository and edits

- Missing context usually means the file is ignored, protected, binary, over
  1 MiB, outside the workspace, or beyond a selection budget.
- A conflict/stale result means the reviewed base content changed. Preserve the
  user's newer content and request a fresh preview; never force the old patch.
- An orphaned/interrupted session must be reconciled. Use the reported recovery
  ID/digest with `--recover ... --approve` only after reviewing it.

## Validation

- `EXECUTOR_UNAVAILABLE`: install Bubblewrap on supported Ubuntu and ensure
  unprivileged user namespaces are enabled. The CLI intentionally has no weak
  shell fallback.
- In containers, run with an init process (for example `docker run --init`) so
  cancelled descendants are reaped.
- A nonzero command receipt is a truthful validation failure, not an adapter
  crash. Check bounded stdout/stderr and the approved command.

## Local sessions and support bundle

Persistence exists only when `--session-dir` is set. Back up the directory
before upgrades/downgrades. For a support report include package/Node/OS
versions, the safe error code, redacted JSON events, and repository fixture
revision. Never include `.env`, source secrets, provider keys, or raw protected
files.
