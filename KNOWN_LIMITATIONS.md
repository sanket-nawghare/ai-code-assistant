# Known limitations — 0.1.0

- Only Ubuntu 24.04 x86-64 with Node 24/26 is supported. macOS, Windows, ARM,
  containers without an init process, and other runtimes are unverified.
- Repository correctness is evaluated for TypeScript/JavaScript in one local
  worktree, up to 10,000 eligible files or 100 MiB. No semantic language server
  or cross-repository/submodule analysis is included.
- Edits replace complete UTF-8 text-file contents and multi-file operations are
  journaled but not filesystem-atomic. Binary/generated/ignored/oversized files
  are excluded.
- Validation requires Bubblewrap, runs without network, and supports only
  shell-free commands inferred from inspected project configuration.
- Gemini is the only included live provider wrapper. Model behavior remains
  stochastic; deterministic tests do not imply every prompt will succeed.
- Local sessions have a version-1 schema and no migration from future schemas.
  Concurrent writers and shared/cloud stores are unsupported.
- The npm scope has not been reserved and the repository license notice has not
  received legal review. Artifacts are private/internal only.

