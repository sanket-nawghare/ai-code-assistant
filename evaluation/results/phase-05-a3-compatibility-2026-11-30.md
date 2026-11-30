# Phase 05.A.3 compatibility verification — 2026-11-30

## Release candidate

- Host: Ubuntu 26.04.1 x86-64, Node 24.13.0, pnpm 12.21.0
- Advertised OS target: Ubuntu 24.04 LTS x86-64
- Advertised runtimes: Node 24 and Node 26
- CI matrix: Ubuntu 24.04 with Node 24 and 26

## Results

| Environment | Result | Evidence |
| --- | --- | --- |
| Ubuntu 24.04 / Node 24.13.0 / Bubblewrap 0.9.0 | Pass | Clean build, format, lint, architecture, type declarations, 121 tests, package exports |
| Debian Bookworm / Node 26 / Bubblewrap | Pass | The complete `npm run check` suite in the official Node 26 container |
| Host / Node 24.13.0 / Bubblewrap 0.11.1 | Pass | Clean TypeScript build followed by the complete release check |

The Ubuntu container used an init process. A diagnostic run without an init
process left cancelled child processes as zombies under the container shell's
PID 1; this was a container orchestration omission, not a product leak. The
supported test and deployment configuration therefore requires a normal init
process (or `docker run --init`) when the CLI is itself PID 1 in a container.

The clean build exposed two missing TypeScript project references. The local
storage package now explicitly references core, and the CLI explicitly
references the executor package. A full `tsc --build --clean` followed by the
release check confirms that no previous incremental output is required.

Platform omissions and path/process behavior are documented in
`docs/compatibility.md`. macOS, Windows, ARM, and Node versions outside the
declared engine range remain unverified and unsupported for the MVP.
