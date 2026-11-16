# Architecture and package boundaries

## Structural rule

The assistant is a library with host adapters. The CLI and future VS Code extension depend on public library exports. The library never imports either host. Hosts render events and collect user input; engine policy validates authorization independently of presentation.

```text
CLI host                     VS Code host (later)        Other SDK consumers
   \                              |                         /
    +------------- Public assistant API -------------------+
                                  |
                    Session / bounded run controller
                                  |
            Context selection + policy + tool dispatcher
                                  |
      Provider wrapper | Workspace | Executor | Store | Telemetry
                        injectable adapters
```

## Proposed repository layout

```text
packages/
  core/                    # Public SDK, contracts, orchestration, policy
  provider-gemini/         # Gemini API wrapper implementing ProviderAdapter
  provider-<vendor>/       # Optional additional provider wrappers
  workspace-local/         # Local filesystem/search and patch application
  executor-local/          # Process execution and supported isolation
  storage-local/           # Optional local session store
  cli/                     # Configuration, terminal rendering, approvals
  vscode/                  # Added in Phase 06
examples/
  embedded-host/           # Uses only documented public SDK exports
tests/
  fixtures/                # Small repositories and adversarial inputs
  integration/
  evaluation/
docs/
  api/
  guides/
  decisions/
plan/                      # This implementation roadmap
```

Keep contracts in `core` initially; split a contracts package only if packaging constraints justify it. Avoid creating an HTTP service merely to connect the CLI to the library. A future service can wrap the same contracts with an authenticated transport.

## Responsibilities

| Component | Owns | Must not own |
| --- | --- | --- |
| Core | Session lifecycle, context budget, run loop, tool schema, approval validation, result synthesis | Terminal prompts, editor APIs, provider-specific public types |
| Provider wrapper/adapter | Translate normalized requests to one vendor API; inject authentication; normalize streams, errors, capabilities, and usage | Leaking vendor types into core or deciding whether a tool is authorized |
| Workspace adapter | Authorized search/read, file versions, proposals, guarded writes, recovery receipts | Trusting model-selected paths without validation |
| Executor adapter | Command preview, process lifecycle, output bounds, timeout, isolation capability reporting | Implicit permission escalation or credential harvesting |
| Session store | Versioned records, retention, reload, crash reconciliation metadata | Storing raw credentials or silently resuming side effects |
| Host | User interaction, secret loading, display, approval responses, host-specific context | Bypassing core policy to execute model requests |

## Decisions to carry into implementation

- Start with one active run per session and one writer per workspace. Isolate sessions and enforce concurrency guards rather than accepting overlapping mutations.
- Use a single bounded agent loop with explicit step, token, time, and tool-output limits. Introduce a planner only if evaluations show a need.
- Keep orchestration behind the run controller so a later workflow runtime can reuse tool dispatch, approvals, budgets, and events. Evaluate LangGraph behind that boundary; expose portable workflow definitions rather than framework objects.
- Start with file discovery and lexical search. Add syntax-aware or semantic retrieval in Phase 07 based on measured failures.
- Inject filesystem/process adapters. A default local bundle may simplify construction, but raw environment reads and process exits stay outside core.
- Keep the AI provider configurable. The host resolves provider/model configuration and credentials, then constructs the matching provider wrapper. Core communicates only through `ProviderAdapter`; selecting Gemini, OpenAI, or a future local provider must not change session, policy, tool, or event contracts.
- Use asynchronous public APIs. Streaming is available through an event iterator and authoritative completion through a result promise.
- Persist minimal metadata by default. Durable session content is configurable; index and history directories have explicit retention controls.
- Treat model output and repository content as untrusted input. Every tool invocation passes schema validation and policy enforcement.
- The minimum public compatibility promise includes API types, event versions, error codes, and serialized session schema. Keep internal prompts and orchestration details private.

## End-to-end flow

1. Host resolves provider/model configuration and credentials, constructs the matching provider wrapper plus other adapters, and creates an assistant instance.
2. Host opens a workspace and session. Core checks capabilities and policy compatibility.
3. Host starts a request with context hints and an abort signal.
4. Core gathers bounded permitted context and asks the provider for a response or tool request.
5. Core validates each tool request. Reads can proceed under policy; side effects create an immutable approval request.
6. Host returns a decision. Core checks run, proposal, digest, expiry, and current workspace version before execution.
7. Adapter returns structured evidence. Core emits progress and optionally continues within remaining limits.
8. Core produces a result separating proposed, applied, validated, failed, and unverified work. Host presents it and disposes resources when finished.

## VS Code readiness before the extension exists

- Resource references use a host-neutral workspace identifier and relative path; UI code maps them to editor URIs.
- Context can include selections, diagnostics, and versioned text snapshots without importing VS Code types.
- Patch proposals reference base content versions. An editor workspace adapter can reject stale buffers and apply editor-native changes.
- Core supports asynchronous approval, cancellation, structured progress, and host disconnect handling.
- Contract tests run the workflow through both a terminal-like host and an in-memory editor-like host by Phase 05.

The initial SDK is intended for supported desktop/server runtimes, not browser execution. A web host would require a service or suitable browser adapters and a separate security review.

## Personalization and workflow extension points

Phase 09 introduces optional preference storage and resolution distinct from session history. Use stable interaction/artifact IDs for feedback, host-supplied profile/workspace identity, and bounded preference context. Resolution records provenance and effective revisions; it does not expand tool permissions.

Phase 10 introduces a skill registry and a workflow runtime that use the existing dispatcher. A visual canvas edits serialized definitions and consumes node events; orchestration and credentials remain in the host/runtime process. A VS Code webview can communicate with its extension host without requiring a hosted service.

Candidate later packages are `personalization/`, `workflow/`, an optional `runtime-langgraph/`, and `workflow-editor/`. Add them only in the relevant phases; the base SDK must work without memory storage or canvas dependencies. [Detailed design and framework sources](./personalization-and-workflows.md).
