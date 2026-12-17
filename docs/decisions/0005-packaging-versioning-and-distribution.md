# Decision 0005 — Packaging, versioning, distribution, and license

- Status: Accepted for initial implementation
- Date: 2026-11-16
- Decision ID: D08
- Task: P00.B.4

## Context

The monorepo needs package boundaries that prove the SDK/host separation without
accidentally creating public compatibility commitments or publishing incomplete
security behavior. Consumers need an explicit import surface, reproducible
artifacts, and a coherent version story before a public release.

## Decision

### Initial packages

Phase 01 may create these npm-compatible workspace packages:

| Workspace name | Responsibility | Initial public entry points |
| --- | --- | --- |
| `@ai-code-assistant/core` | Public SDK contracts, lifecycle, policy, orchestration | `.` only |
| `@ai-code-assistant/provider-gemini` | Gemini provider adapter | `.` only |
| `@ai-code-assistant/workspace-local` | Local workspace/search adapter | `.` only |
| `@ai-code-assistant/executor-local` | Local process adapter and capability report | `.` only |
| `@ai-code-assistant/storage-local` | Optional local session store | `.` only |
| `@ai-code-assistant/cli` | Thin terminal host and executable | `.`, plus `ai-code-assistant` bin |

These names are internal coordinates, not a claim that the npm scope is owned or
available. Before public publishing, Phase 05 must verify the chosen registry
scope and either reserve it or rename packages through an ADR update. The root
workspace is always `private: true` and is never published.

Keep contracts in `core` until a demonstrated non-core consumer needs a
standalone contracts artifact. Do not create placeholder packages for VS Code,
personalization, workflows, or alternate providers before their phases.

### Export and artifact rules

Each publishable library package must:

- be ESM-only with `type: "module"` and Node engine range `>=24 <27`;
- publish an explicit root `exports` entry with separate `types` and `import`
  targets, and no default access to `src/`, tests, fixtures, or internals;
- emit `.d.ts` declarations and source maps without embedding repository paths
  or source content outside that package;
- define a narrow `files` allowlist containing compiled output, package README,
  package metadata, notices, and the selected license;
- declare runtime dependencies directly and keep development/build tools in the
  root or package `devDependencies`;
- avoid install/postinstall scripts and import-time environment reads, network
  calls, filesystem scans, telemetry, or process exits;
- pass `pnpm pack --dry-run` content inspection and installation into a clean
  external sample before a distribution is accepted.

The CLI package may declare a bin entry with a Node shebang. Importing its
library entry must not execute the CLI. The future VS Code host consumes public
SDK exports and bundles at the host boundary; it never imports package source.

### Versioning

- Start all publishable packages at `0.1.0` and version them as one fixed group
  through the MVP. A release updates every package version even when only some
  artifacts changed, keeping the tested compatibility set obvious.
- Follow Semantic Versioning. During `0.x`, increment minor for any public
  contract break and patch for backward-compatible fixes/additions. Public
  `1.0.0` begins only after the Phase 05 gates and explicit API review.
- Maintain a human-reviewed changelog entry for every release. Automating
  changelog/version PRs may be selected during repository bootstrap, but no
  release tool becomes part of runtime packages.
- Event, approval, receipt, adapter, and store schema versions remain explicit
  inside their payloads. An npm version change does not silently migrate or
  reinterpret persisted authority.
- Support only combinations shipped in the same fixed release. Mixed internal
  package versions may fail with `UNSUPPORTED_CAPABILITY` or an adapter contract
  version error rather than degrade silently.

### Distribution channel

The first distribution is private/internal. Phase 01–04 consumers use workspace
packages and inspected local tarballs. If an internal registry is available, a
prerelease such as `0.1.0-alpha.N` may be published under a non-`latest` tag only
after the same pack/install checks; registry access is not required for MVP
development.

No package is published publicly until Phase 05 verifies package-scope
ownership, provenance/CI identity, dependency licenses, security documentation,
installation on supported platforms, public API declarations, examples, and
release evaluation evidence. Publication, deprecation, and unpublishing are
human-approved release actions, never assistant side effects.

### License

Apache License 2.0 is selected for the intended public release because its
permissive terms and explicit patent grant fit a reusable SDK. The canonical
license text, copyright holder, year range, package notices, and dependency
license audit must be added/verified before any external distribution.

Until that repository-level license file and holder information are reviewed,
this source remains internal and the ADR does not itself grant distribution
rights. Do not copy a placeholder holder into published artifacts.

## Compatibility promise

Internal `0.x` consumers receive documented public entry points, types, event
schema, error codes, and serialized records for the exact released version.
Deprecations should remain for at least one minor version when security and
safety permit. Security fixes may remove unsafe behavior immediately with a
clear changelog and migration note.

Provider model IDs, prompts, internal orchestration, CLI presentation, and
unexported modules are not compatibility surfaces. Changing a configured model
still requires evaluation evidence even when it is not a SemVer break.

## Alternatives considered

| Option | Outcome |
| --- | --- |
| Public packages during Phase 01 | Rejected; contracts and safety behavior have not passed MVP gates |
| Independent package versions | Deferred; it adds compatibility matrices before independent release cadence provides value |
| CommonJS plus ESM | Deferred under Decision 0003 until a confirmed consumer requires CommonJS |
| One package containing SDK and CLI | Rejected because it weakens the host/library boundary and external-consumer test |
| MIT license | Viable, but Apache-2.0 is preferred for its explicit patent terms |

## Review triggers

Review when a registry scope is selected, a real consumer needs a new entry
point/module format, packages can release independently with a tested matrix, a
legal review changes the license, or the project prepares `1.0.0`.

## Sources

- [Node.js package entry points](https://nodejs.org/download/release/latest-v24.x/docs/api/packages.html)
- [Semantic Versioning 2.0.0](https://semver.org/)
- [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)
