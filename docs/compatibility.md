# MVP compatibility matrix

The 0.1.x MVP support claim is intentionally narrow.

| Area | Supported | Verification |
| --- | --- | --- |
| Operating system | Ubuntu 24.04 LTS, x86-64 | Clean build, package exports, filesystem/path, process cancellation, and 121 deterministic tests |
| Runtime | Node.js 24 and 26 | Node 24 on Ubuntu 24.04; Node 26 on Debian Bookworm plus the same CI job definition on Ubuntu 24.04 |
| Package manager | pnpm 12 | Clean workspace install/build and packed-consumer checks |
| Repositories | One local Git worktree; TypeScript/JavaScript; up to 10,000 eligible files or 100 MiB | Repository and adversarial fixtures |
| Command isolation | Linux with Bubblewrap | Capability probe and process-tree cancellation tests |

macOS, Windows, ARM, Node versions outside `>=24 <27`, nested repositories,
submodules, and repositories above the documented size envelope are not part of
the MVP support claim. Read-only operation may work on other POSIX systems, but
must not be represented as verified support. Command execution fails closed
when the required isolation capability is unavailable.

Paths are treated as UTF-8 workspace-relative paths. The test suite covers
spaces, Unicode names, traversal attempts, symlinks, mixed line endings,
stale snapshots, dirty worktrees, cancellation, and process-tree cleanup.

