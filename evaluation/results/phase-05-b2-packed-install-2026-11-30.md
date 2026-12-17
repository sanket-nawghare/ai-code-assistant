# Phase 05.B.2 packed installation — 2026-11-30

All six runtime packages were built and packed with pnpm. Tarball inspection
confirmed that each artifact contains only its compiled `dist` tree, README,
and package metadata. Workspace dependency ranges were rewritten to normal
`^0.1.0` package ranges.

The six tarballs were installed together, without lifecycle scripts, into a
new temporary npm project outside the workspace. The consumer imported the core
SDK and verified its contract/schema constants. The installed CLI executable
also rendered its help successfully. No workspace symlink, source import,
pre-existing `node_modules`, or registry package was used.

The repeatable check is `npm run artifacts:verify`. Artifacts remain
internal-only until the project license notice is reviewed.
