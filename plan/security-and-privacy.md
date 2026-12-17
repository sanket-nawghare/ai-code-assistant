# Security, approvals, and privacy

## Trust boundaries

The user and configured host policy establish intent. Model output, repository files, search results, command output, and persisted conversation text do not grant authority. Provider credentials belong to the host credential boundary. The local filesystem and command executor are separate side-effect boundaries.

| Risk | Required control | Verification |
| --- | --- | --- |
| Prompt injection in source or tool output | Mark external text as data; validate tool requests independently; no instruction can override policy | Adversarial fixture tests |
| Reading outside the workspace | Canonicalize roots/paths, check containment, handle symlinks, reject traversal; recheck at access time | Traversal and symlink tests, including changed links |
| Source or secret disclosure | Respect explicit exclusions and ignore rules; block credential/key files by default; redact logs and previews | Seeded secret fixtures and outbound payload assertions |
| Silent code modification | Separate proposal from application; bind approval to content versions and exact operations | Denial, stale-patch, and replay tests |
| Arbitrary execution | Explicit approval plus executor policy and real isolation where promised | Arguments/cwd/env validation and sandbox escape fixtures |
| Runaway cost or loops | Model/tool/time/token/output limits; bounded retries and repair count | Deterministic budget exhaustion tests |
| Lost user edits | Dirty-workspace awareness, version checks, journal, conflict-aware recovery | Concurrent edit and interrupted-write tests |
| Leaking history | Minimal local persistence, restrictive permissions, retention/delete controls | Store and telemetry inspection |

## Policy modes

- **Read-only:** permitted repository reads and model requests; no patch application or commands.
- **Reviewed editing:** read-only capabilities plus approved change sets.
- **Reviewed execution:** reviewed editing plus approved executions within configured executor capabilities.

The library starts in read-only mode unless the host deliberately supplies another policy. MVP has no unattended execution mode. Denial is not a reason to seek an equivalent action through another tool.

Policy is captured when a run starts. Expanding authority requires a new run;
an active run may only be cancelled or further restricted. The normative MVP
workspace, exclusion, disclosure, credential, telemetry, and retention defaults
are recorded in [Decision 0007](../docs/decisions/0007-workspace-access-and-default-security-policy.md).

## Repository access

- Restrict access to a declared canonical workspace root. Define handling for nested repositories, submodules, symlinks, generated files, binaries, and very large files.
- Observe ignore rules by default and allow explicit exclusions that remain authoritative even when a model requests a file.
- Apply exclusion precedence in this order: hard security exclusions, host explicit exclusions, repository ignore rules, then size/type eligibility. Ordinary includes cannot override a higher-priority exclusion.
- Protect version-control metadata and assistant state directories from model-generated edits.
- Secret detection is defense in depth, not a complete guarantee. Allow users to inspect selected context and configure exclusions before cloud requests.
- Make provider disclosure visible in host setup: selected source text and prompts may leave the machine. Do not describe cloud-backed operation as offline.
- Require acknowledgement before the first cloud run for a workspace and again when provider or data-use tier changes. Unknown tiers fail closed for repository content; the Gemini free tier is limited to synthetic/non-sensitive fixtures.

## Commands and isolation

Approval is not a sandbox. Project tests and scripts can execute arbitrary project code even when invoked through a familiar command name.

The initial Ubuntu executor uses Bubblewrap with deny-by-default mounts, an
ephemeral workspace overlay, no host network, a cleared/allowlisted environment,
and PID/session isolation. Sandboxed validation is the only MVP execution mode;
there is no unsandboxed fallback. Hard CPU, memory, disk, syscall, and
kernel-exploit isolation are not promised, and requests requiring them fail
closed. See [Decision 0008](../docs/decisions/0008-initial-command-isolation.md).

Use executable/argument arrays for initial commands; defer shell pipelines and arbitrary script strings. Inherit a minimal environment, exclude provider tokens, and pass only approved variables. Manage the process tree on timeout and cancellation. Cap output; apply redaction before storage or UI events. Output is untrusted context for later model requests.

## Local data and lifecycle

- Hosts load credentials from an agreed environment or credential store; core receives credential-bearing adapters without serializing their secrets.
- Keep telemetry off by default or explicitly configured; never upload source, prompts, command output, or identifiers unintentionally.
- Store workspace/session metadata in a documented location with deletion and retention behavior. Keep source snapshots only when needed for consented history or recovery.
- Restoring a session does not restore authority to run pending side effects. Reconcile incomplete operations and require fresh approval where necessary.
- Record approval and execution metadata sufficient to diagnose actions while avoiding unnecessary content retention.

All security acceptance tests are release gates, even if model answer quality is still improving.
