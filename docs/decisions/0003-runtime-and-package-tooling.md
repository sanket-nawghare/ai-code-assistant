# Decision 0003 — Runtime and package tooling

- Status: Accepted for initial implementation
- Date: 2026-11-16
- Decision ID: D02
- Task: P00.B.1

## Context

The SDK, CLI, and future VS Code host need one reproducible TypeScript toolchain
without making the public core depend on terminal or editor runtimes. The
initial target must be supported upstream, compatible with the verified Ubuntu
platform, and able to publish explicit package entry points and declarations.

## Decision

### Runtime

- Use Node.js `24.22.3` as the pinned development and baseline CI runtime. The
  pin is stored in `.node-version`.
- Publish Node-targeted packages with an initial engine range of `>=24 <27`.
  Test the floor on the pinned Node 24 release and add Node 26 LTS to CI once the
  workspace is bootstrapped. Alpha and odd-numbered non-LTS releases are not
  release targets.
- Target ES2022 language/library semantics initially. Do not use a newer Node
  API in the public core when an injected adapter can own it.

As of this decision, the Node.js project lists Node 24 and 26 as LTS and advises
production applications to use Active or Maintenance LTS releases. Node 24 is a
more conservative floor for embedders while Node 26 coverage detects forward
compatibility. The exact patch pin is intentionally renewable without changing
the supported major range.

### Language and workspace tooling

- Use TypeScript 7.0 as a project-local development dependency, with strict
  checking and project references. Do not depend on a global compiler.
- Use pnpm 12 workspaces with a committed lockfile. Pin the exact pnpm release
  through the root `packageManager` field when Phase 01 creates `package.json`.
- Use native ECMAScript modules. Compile libraries with `module` and
  `moduleResolution` set to `NodeNext`; include file extensions in relative
  runtime imports.
- Use `tsc --build` for declarations, type checking, and unbundled package
  output. Use the Node built-in test runner for the foundation unless a measured
  test requirement justifies another framework.
- Use esbuild only at host packaging boundaries that need bundling, beginning
  with the future VS Code extension. Bundling does not replace `tsc` type checks.

TypeScript's official setup guidance recommends a project-local package and
lockfile for reproducibility. Its Node module guidance resolves package
`exports` under `NodeNext`. pnpm 12 is the current documented release line and
supports both Node 24 and Node 26.

### Package shape

- Create a private pnpm workspace in Phase 01. Each publishable package owns a
  `package.json`, declaration output, tests, and an explicit `exports` map.
- Expose one documented root entry point per package at first. Add subpath
  exports only when they represent a deliberate compatibility boundary.
- Prevent consumers from importing `src/` or other internals through the
  `exports` map and package-content checks.
- Keep `@types/node` out of public core declarations. Node-specific workspace,
  executor, CLI, and provider packages may depend on it.
- Publish ESM only for the initial internal distribution. Reconsider dual ESM
  and CommonJS output only if a real consumer cannot bundle or import ESM.

Node's package documentation recommends `exports` for new packages and notes
that it encapsulates undeclared subpaths. VS Code recommends bundling extensions,
excluding its runtime-provided `vscode` module, and running `tsc` separately
because esbuild does not type-check.

## Constraints for the future VS Code host

The desktop extension will bundle its host adapter and SDK dependencies. The
extension package selects its own compatible VS Code engine and verifies the
actual extension-host runtime in Phase 06. Core contracts use web-compatible
language primitives; local filesystem and process capabilities arrive through
Node-specific adapters. A browser/web extension is not part of the MVP and
would require alternate adapters.

## Alternatives considered

| Option | Outcome |
| --- | --- |
| Node 26 as the minimum | Rejected for the initial floor because it entered LTS recently and narrows embedder compatibility without an MVP need |
| Node 22 as the minimum | Rejected because its remaining support window is too short for the planned MVP lifecycle |
| npm workspaces | Viable, but pnpm's explicit workspace model and strict dependency layout better expose undeclared package coupling |
| Dual ESM/CommonJS output | Deferred; it doubles package conditions and verification without a confirmed CommonJS consumer |
| Bundle every SDK package | Rejected; unbundled modules and declarations are easier for library consumers to inspect and compose |

## Verification and update policy

Phase 01 must prove clean install, build, tests, declaration generation, package
content, and import from an external sample on Node 24. CI then repeats supported
checks on Node 26. Renovating patch/minor tool versions requires the same checks;
changing the runtime floor, module format, or public export conditions requires
an ADR update.

## Sources checked on 2026-11-16

- [Node.js release status](https://nodejs.org/en/about/previous-releases)
- [Node.js package entry points](https://nodejs.org/download/release/v24.22.2/docs/api/packages.html)
- [TypeScript project installation](https://www.typescriptlang.org/download/)
- [TypeScript Node module resolution](https://www.typescriptlang.org/docs/handbook/esm-node.html)
- [pnpm installation and compatibility](https://pnpm.io/installation/)
- [VS Code extension bundling](https://code.visualstudio.com/api/working-with-extensions/bundling-extension)
