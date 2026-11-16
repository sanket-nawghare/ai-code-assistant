# Decision 0007 — Workspace access and default security policy

- Status: Accepted for MVP
- Date: 2026-11-16
- Decision IDs: D09
- Task: P00.C.1

## Context

The assistant reads untrusted repositories and may send selected context to a
configured model provider. A host must not turn model output, repository text,
or user convenience defaults into authority to read secrets, leave the
workspace, modify files, run commands, retain content, or disclose source to an
unexpected service.

## Decision

### Default policy and authority

New assistants start in read-only mode. The default permits policy-filtered
workspace discovery/read operations and configured model requests; it permits
no file writes and no command execution. Reviewed editing and reviewed
execution require explicit host configuration. MVP has no unattended execution
mode and no persistent broad approvals.

Policy is captured at run start. A host may tighten an active run by cancelling
or denying operations, but expanding authority requires a new run. Model output,
repository content, search results, command output, and restored session data
never grant authority.

### Workspace boundary

The host supplies one workspace root. The workspace adapter canonicalizes it
when opened and rejects an absent, non-directory, or inaccessible root. Every
discover, search, read, prepare, apply, and recovery operation:

1. accepts a workspace-relative path only;
2. rejects absolute paths, NUL bytes, traversal, and malformed segments;
3. resolves and rechecks containment at access time, including changed
   symlinks and parent directories; and
4. fails closed when containment or file identity cannot be established.

Symlinks whose resolved target is outside the canonical root are never read or
written. Nested repositories and submodules are separate workspaces and are not
traversed automatically. Race-safe platform primitives should be used where
available; a changed path/version produces a conflict rather than a retry that
widens access.

### Exclusions

Exclusion precedence is: hard security exclusions, host explicit exclusions,
repository ignore rules, then size/type eligibility. A lower-priority include
cannot override a higher-priority exclusion in the MVP.

Hard exclusions include version-control internals, assistant state, dependency
and generated-output directories, environment files, private keys, credential
stores, and common token/certificate artifacts. The initial deny patterns
include `.git/**`, `.ai-code-assistant/**`, `.env`, `.env.*`, `*.pem`, `*.key`,
`*.p12`, `*.pfx`, and known package-manager credential files. Hosts may add
patterns but cannot disable hard exclusions through ordinary run input.

Repository ignore rules are observed for discovery and model context by
default. Explicit host exclusions remain authoritative even if a model requests
the path. Secret scanning is additional defense; it does not make an otherwise
excluded file safe. Rejections expose the path and policy reason when safe, not
the protected content.

### Cloud disclosure and provider tier

Before the first cloud-backed run for a workspace, the host displays the
provider, model, remote endpoint category, configured data-use/retention tier,
and that selected prompts/source may leave the machine. The user must explicitly
acknowledge that disclosure; changing provider or data-use tier requires a new
acknowledgement. Local providers are labeled local rather than silently treated
as cloud-equivalent.

The Gemini free tier is approved only for synthetic and non-sensitive fixtures
because submitted content may be used for product improvement. Real repository
content requires an approved paid tier where content is not used for product
improvement or a reviewed local provider. The provider wrapper reports the
configured tier; an unknown tier fails closed for repository content.

The host provides a reviewable context manifest before transmission: paths,
ranges, byte/token estimates, exclusion reasons, provider/model, and request
budget. Raw secret values never appear in that manifest or logs.

### Credentials, telemetry, and retention

Hosts load provider credentials from environment variables or a credential
store and inject a credential-bearing provider wrapper. Core, events, session
records, telemetry, errors, and approval digests never serialize credential
values.

Telemetry and durable session persistence are off by default. The default
session store is ephemeral. If durable local storage is enabled later, its
directory is user-only (`0700`) and content files are user-only (`0600`) on the
verified POSIX target, with documented retention and deletion. Content
telemetry requires separate explicit configuration and is not part of MVP
defaults.

## Verification gates

- Traversal, absolute-path, symlink escape, changed-symlink, nested-repository,
  and excluded-file fixtures are denied without protected reads.
- Outbound payload capture proves seeded secrets and excluded content are
  absent.
- A fresh assistant cannot write or execute; denial cannot be bypassed through
  an equivalent tool request.
- Cloud runs require the correct disclosure acknowledgement and reject unknown
  or free data-use tiers for real repository content.
- Events, errors, evidence, and stored records contain no credential values.
- Telemetry and durable persistence remain inactive unless configured.

## Consequences

The workspace adapter, host configuration, provider wrapper, and test fixtures
share responsibility but core policy remains authoritative. Convenience
features may reduce repeated prompts only within the same disclosed provider
tier and cannot weaken path, exclusion, approval, or retention rules.

## Review triggers

Review when another operating system is added, browser/remote workspaces are
supported, a provider changes its data-use terms, durable storage ships, users
need controlled access to an excluded artifact, or race-safe containment cannot
be enforced by an adapter.
