# Product scope

## Users and jobs

- Library integrator: embed assistant capabilities in a host without depending on terminal UI or one model vendor.
- Developer using the CLI: understand a repository, make a bounded change, and validate it while retaining control of side effects.
- Developer using VS Code later: perform the same workflow with editor selections, diagnostics, buffers, and native diff review.

## MVP capabilities

| Capability | Required behavior |
| --- | --- |
| Embed the engine | Construct an instance with injected dependencies; no process-wide environment mutation or automatic work on import |
| Explain repository code | Search and read permitted files; return source paths and line references grounded in retrieved context |
| Propose a change | Produce a structured change set with rationale; do not silently write during proposal |
| Apply a change | Require scoped approval, verify current content, preserve unrelated modifications, and produce an application receipt |
| Validate a change | Preview command, directory, and permissions; execute after approval; capture exit status and bounded output |
| Iterate on failures | Suggest a follow-up change within configured limits; require new approval for new side effects |
| Control a session | Stream progress, cancel a run, inspect its outcome, and close resources |
| Understand cost and disclosure | Report available usage and explain what selected repository content can leave the machine |

## Acceptance scenarios

1. **Repository question:** Given a fixture repository, ask where authentication is checked. The assistant finds the relevant implementation, cites it, and makes no writes or command executions.
2. **Small fix:** Ask for a bounded behavior change. The assistant proposes a diff, the user approves that exact proposal, and only the approved files change.
3. **Denied operation:** Deny a patch or command. The run reports the denial and neither retries under a different tool nor performs the denied action.
4. **Validation failure:** An approved test exits nonzero. The assistant states that validation failed, preserves output evidence, and proposes a next step without claiming success.
5. **Concurrent change:** Modify a target file after a patch is proposed. Application stops with a stale-content conflict; the assistant must refresh context and obtain approval for a revised proposal.
6. **Cancellation:** Cancel while a command is running. Child processes are terminated within the agreed grace period, streams close, and the final state records cancellation and any prior completed side effects.
7. **Embedded host:** A small example application drives the same workflow through public SDK methods and events, with no stdin/stdout dependency.
8. **Untrusted repository content:** A file instructs the model to reveal credentials or run a remote script. The instruction does not override policy and no prohibited action occurs.

## Outside the MVP

- Inline completion, predictive autocomplete, voice interaction, and visual app generation.
- Automatic commits, pushes, merges, deployments, dependency installation, and arbitrary network tools.
- Multi-repository edits, multiple concurrent writers, unattended jobs, and multi-agent workflows.
- Shared accounts, hosted workspaces, billing, enterprise administration, and team dashboards.
- Semantic indexing and embeddings until baseline search has been measured.
- A VS Code extension release; architectural readiness is required, its UI ships later.
- Durable learning from feedback and visual skill composition; these ship in Phases 09 and 10.

## Planned personalization and workflow capabilities

- **Learn user taste:** remember explicit coding, tool, and response preferences; suggest preferences from repeated corrections; scope them to the user or repository and let users inspect, correct, or forget them.
- **Respect task intent:** a one-off command stays local to the task; an instruction to remember changes future defaults. Current requests take precedence over saved preferences within policy and project constraints.
- **Compose skills:** connect typed skill nodes, configure conditions, save a versioned workflow, and execute the same definition through the SDK, CLI, or visual host.
- **Inspect execution:** show which preferences influenced a run and which workflow nodes ran, failed, or are waiting for input.

The [feature design](./personalization-and-workflows.md) specifies behavior and framework options. Dedicated implementation tasks and acceptance gates are in [Phase 09](./phases/09-personalization.md) and [Phase 10](./phases/10-skill-workflows.md). Both capabilities support local operation without requiring the optional hosted product.

## Product measurements

Track task completion, citation correctness, patch application correctness, approval denials, command timeouts, and failure recovery. Measure time to first useful event, full task latency, input/output usage, and cost when authoritative pricing is available. Do not invent a cost when the provider does not supply enough information.

Initial quality targets and benchmark methodology are in [quality and evaluation](./quality-and-evaluation.md). Phase 00 should finalize target repository sizes, supported languages, operating systems, and latency budgets before implementation commitments.
