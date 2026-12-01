# Phase 06 — VS Code extension host

Outcome: a VS Code interface that reuses the released library's workflows.  
Dependencies: Phase 05 public SDK; runtime compatibility checked in Phase 00.  
Deliverables: extension package, editor workspace adapter, native review/approval flow, editor integration tests.

## 06.A — Build the host shell

- [x] **P06.A.1:** Create the extension package using the chosen supported VS Code API/runtime baseline and public SDK imports.
- [x] **P06.A.2:** Wire activation, disposal, workspace selection, commands, settings, and host-managed credential access.
- [x] **P06.A.3:** Present streamed messages, tool progress, references, cancellation, and terminal results in an appropriate editor view.
- [x] **P06.A.4:** Respect workspace trust. Declare supported local, remote, virtual, and multi-root cases; disable unsupported capabilities explicitly.

## 06.B — Integrate editor context and edits

- [x] **P06.B.1:** Translate active document, selected ranges, diagnostics, and open-buffer snapshots into SDK context hints.
- [x] **P06.B.2:** Implement a workspace adapter that reads current unsaved buffers and returns editor document versions.
- [x] **P06.B.3:** Render proposed changes in native diff views and apply approved operations through supported editor edit APIs with version checks.
- [x] **P06.B.4:** Handle dirty buffers, externally modified files, document closes, renames, and multi-file partial failures without silently overwriting content.
- [x] **P06.B.5:** Route command approvals and output through the established executor contract. Define whether validation uses saved files or a materialized snapshot; never claim disk tests validate unsaved buffers automatically.

## 06.C — Validate and distribute

- [x] **P06.C.1:** Run common SDK acceptance scenarios through the extension, including deny, cancel, provider failure, stale buffer, and extension reload.
- [x] **P06.C.2:** Test extension activation, responsiveness, cleanup, keyboard access, readable statuses, and restricted-workspace behavior.
- [x] **P06.C.3:** Package and install the extension in a clean editor profile; document credentials, data flow, supported environments, and limitations.
- [x] **P06.C.4:** Release an editor beta through the agreed channel and collect workflow-specific feedback before expanding editor features.

## 06.D — Add the sidebar chat experience

- [x] **P06.D.1:** Contribute a dedicated Activity Bar container and secure, theme-aware sidebar webview shell without weakening extension-host boundaries.
- [x] **P06.D.2:** Render conversation turns, streaming output, progress, references, terminal states, and stop controls through a typed host/webview protocol.
- [x] **P06.D.3:** Move question, edit, apply, validation, and exact approval interactions into the chat while retaining native diff review and SDK policy enforcement.
- [x] **P06.D.4:** Add new-chat/history behavior, context disclosure, keyboard and screen-reader accessibility, responsive layout, and safe webview state restoration.
- [x] **P06.D.5:** Test the sidebar protocol and security properties, package and clean-install the updated VSIX, and update operator documentation and beta evidence.

## Exit gate

- The extension uses public library contracts and contains no duplicated model orchestration or approval policy.
- Editor and CLI hosts share the same acceptance semantics; editor-specific differences are explicit and tested.
- Unsaved document handling and command validation behavior are truthful and safe.
- The extension can be unloaded or cancelled without leaving active runs or tracked command processes.

Inline completion, code lenses, and advanced refactoring UI are separate follow-up proposals, not requirements for this phase.

## Verification evidence

- 06.A: VS Code 1.146 desktop/workspace baseline, esbuild bundle, public SDK
  boundary checks, activation/disposal and Secret Storage tests, streamed-run
  presentation tests, and local/remote/multi-root/restricted/virtual capability
  tests pass within the 128-test workspace suite.
- 06.B: editor context, unsaved-buffer search/read/versioning, native diff,
  version recheck, dirty/closed/renamed/external-change conflict, partial edit,
  and saved-file validation policy cases pass within the 136-test suite. The
  extension commands now construct the released SDK and adapters end to end.
- 06.C: deny, cancel, provider failure, stale-buffer, reload/unload,
  command-scoped activation, keyboard access, readable status, and restricted
  workspace cases pass within the 143-test repository suite (21 VS Code host
  cases). Full formatting, lint, architecture, type, build, export, and bundle
  checks pass.
- VSIX packaging and clean-profile installation pass on VS Code 1.147.0. The
  private/internal 0.1.0 beta is published locally with a checksum manifest,
  workflow-feedback template, documented Secret Storage/data flow, and public
  distribution explicitly disabled.
- 06.D: the secure sidebar protocol, bounded input/history, CSP, DOM-injection
  controls, keyboard access, context/source rendering, inline approvals,
  cancellation, and terminal truth pass within the 145-test suite. The updated
  seven-file VSIX installs successfully in a clean VS Code 1.147.0 profile.
