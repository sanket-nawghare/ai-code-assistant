# AI Code Assistant — implementation plan

Status: planning; implementation has not started.  
Updated: 2026-11-05

## Product direction

Build a reusable AI code assistant library. Ship a CLI as its first consumer, while keeping the library ready for a VS Code extension and other host applications. Repository understanding, model orchestration, tool policy, patch handling, and execution belong in the library or injectable adapters. Terminal prompts, editor UI, and presentation belong in the host.

The first supported workflow is: open a local repository → ask a question or request a change → inspect relevant context → review a proposed diff → approve application → approve a validation command → receive a summary supported by actual tool results.

## How to use this plan

1. Start with [product scope](./product-scope.md) and [architecture](./architecture.md).
2. Complete [Phase 00](./phases/00-discovery-and-contracts.md), resolving the recorded decisions before selecting dependencies.
3. Implement phases in order through the MVP release. Each phase has deliverables and an exit gate; finish the gate before expanding scope.
4. Use [library contracts](./library-contracts.md), [security](./security-and-privacy.md), and [quality](./quality-and-evaluation.md) as requirements throughout implementation.
5. Update task checkboxes, decision records, and verification evidence as work completes. A checkbox represents completed and verified work, not an intention.

## Roadmap

| Phase | Outcome | Depends on | Release boundary |
| --- | --- | --- | --- |
| [00 — Discovery and contracts](./phases/00-discovery-and-contracts.md) | Agreed product scope, SDK surface, threat model, evaluation fixtures | None | Design approved in repository |
| [01 — Library foundation](./phases/01-library-foundation.md) | Importable engine, provider boundary, event protocol, thin CLI | 00 | Internal SDK prototype |
| [02 — Repository Q&A](./phases/02-repository-understanding.md) | Grounded answers using bounded local context | 01 | Read-only alpha |
| [03 — Reviewed editing](./phases/03-reviewed-editing.md) | Reviewable patches with safe application and recovery | 02 | Editing alpha |
| [04 — Controlled execution](./phases/04-controlled-execution.md) | Approved commands and bounded fix/validate loop | 03 | Feature-complete MVP candidate |
| [05 — Release hardening](./phases/05-mvp-release.md) | Tested, documented SDK and CLI distribution | 04 | MVP release |
| [06 — VS Code extension](./phases/06-vscode-extension.md) | Editor host using the same public library contracts | 05 | Editor beta |
| [07 — Scale and intelligence](./phases/07-scale-and-intelligence.md) | Measured improvements in retrieval, latency, and cost | 05; coordinate with 06 | Optional capability releases |
| [08 — Team and remote use](./phases/08-team-and-remote.md) | Optional authenticated shared/remote execution | 05 plus explicit product decision | Separate product milestone |

Phase 06 and Phase 07 can progress independently after Phase 05 if staffing permits. Phase 08 is deliberately outside the local MVP and requires a new threat model. A browser UI, autonomous background workers, and multi-agent coordination are not prerequisites for the SDK or CLI.

## MVP completion criteria

- A consumer application imports the documented library and completes a session without importing the CLI.
- The CLI can answer repository questions with file references, propose a small change, apply an approved patch, run an approved check, and report the observed outcome.
- The same run can be driven by a non-terminal test host, including approvals, streaming, and cancellation.
- Unapproved edits and commands are blocked by the policy layer; stale approvals cannot authorize changed operations.
- Existing user changes are preserved, excluded files are not sent to a model, and cancellation terminates tracked command processes.
- Provider failures, interrupted writes, and validation failures produce actionable, truthful results.
- Packaging, compatibility documentation, evaluation thresholds, and release checks in Phase 05 pass.

## Planning assumptions

- Library first; CLI first interface; VS Code readiness from the start. These are user requirements.
- Initial use is one developer working in one local repository with credentials supplied by the host.
- TypeScript is the proposed implementation language because the initial hosts can share one library. Runtime versions, libraries, provider choice, and distribution targets are Phase 00 decisions, not fixed commitments.
- One production model provider is sufficient for MVP, but its SDK types must not leak into public contracts.
- Local-first describes orchestration and storage; a configured cloud provider may receive selected source context. Offline operation is not promised.
- Estimates are not commitments. After Phase 00, size each task using team capacity and a provider/packaging spike; prioritize the critical path above.

## Supporting documents

- [Product scope and acceptance scenarios](./product-scope.md)
- [Architecture and package boundaries](./architecture.md)
- [Library API and host integration contracts](./library-contracts.md)
- [Security, approval, and privacy requirements](./security-and-privacy.md)
- [Testing and evaluation strategy](./quality-and-evaluation.md)
- [Delivery process, decisions, and risk register](./delivery-and-decisions.md)
