# AI Code Assistant for VS Code

Desktop/workspace extension host for the public `@ai-code-assistant/core` SDK.
The editor owns presentation, credentials, context hints, and native edit APIs;
core retains orchestration, budgets, approval validation, and terminal truth.

The beta baseline is VS Code 1.146.0 or newer in the 1.x line. This matches the
verified extension-host runtime required by the Node 24 SDK. Browser/web
extensions are not supported.

## Install the beta

Build the VSIX from the repository root with `npm run extension:package`.
Install the resulting file with **Extensions: Install from VSIX...**, then use
**AI Code Assistant: Set Gemini API Key** from the Command Palette. The key is
stored in VS Code Secret Storage, not `.env`, workspace settings, or extension
logs. The configured model name is non-secret and may be set with
`aiCodeAssistant.model`.

The primary keyboard entry points are Ctrl+Alt+A (Cmd+Alt+A on macOS) to ask
about the workspace and Ctrl+Alt+Escape (Cmd+Alt+Escape on macOS) to cancel the
active run. All workflows remain available from the Command Palette.

## Sidebar chat

Select the AI Code Assistant icon in the Activity Bar to open the persistent
chat sidebar. Choose **Ask**, **Preview edit**, **Apply reviewed edit**, or
**Validate**, enter a request, and press **Send** or Ctrl+Enter (Cmd+Enter on
macOS). Streaming model output, progress, source references, terminal status,
and exact approve-once/deny controls stay in the conversation. Source chips
open the referenced editor range; proposed changes still open in VS Code's
native diff editor before approval.

**Preview edit** reviews and approves a proposal without changing any file.
**Apply reviewed edit** applies the approved `WorkspaceEdit` and saves each
created or updated document to disk. If VS Code cannot save a document, the run
reports a partial failure and leaves the dirty editor available for manual
review and saving.

Type `@` in the composer to search workspace files, then select a suggestion
with the mouse or the arrow keys and Enter. For example:

```text
What do you think about @packages/core/src/approval.ts?
```

Paths containing spaces are inserted as quoted mentions, such as
`@"docs/design notes.md"`. Up to four explicit file mentions are prioritized
ahead of selections, the active editor, diagnostics, and repository search;
the overall context remains bounded.

Use **Stop** to cancel the active run and **New chat** to cancel any current run
and clear the visible conversation. Conversation replay is bounded and kept
only in extension memory so a hidden or reconstructed sidebar can recover; it
is not durable chat storage and is cleared when the extension host reloads.
Earlier user and assistant turns in the current chat are also sent as bounded,
untrusted conversation context so follow-up requests can refer to prior work.
The transcript is scoped to one workspace, resets when the selected workspace
changes, and is cleared by **New chat**.

## Data flow

For each run, the host selects exactly one workspace folder and converts open
documents, explicit `@file` mentions, selections, and diagnostics into bounded
SDK context hints. The core SDK selects context; the configured Gemini provider
receives the prompt and selected source text over its API. Native diff views
stay local. Edits require
an exact approval and document-version match, and validation commands require a
separate approval. Optional session persistence stores redacted run metadata in
extension storage; it is off by default.

## Workspace support

- Trusted local file workspaces: read, preview, approved edits, and approved
  validation are supported.
- Trusted remote file workspaces: supported when the extension runs in the
  remote workspace host; validation additionally requires Bubblewrap there.
- Multi-root windows: supported one explicitly selected folder per run. No run
  crosses folder boundaries.
- Untrusted/restricted workspaces: commands may explain the restriction, but no
  file is read or sent to a provider and no edit/command is enabled.
- Virtual workspaces and browser/web extension hosts: unsupported and disabled
  explicitly.

## Validation and unsaved files

Validation uses the existing local executor contract and Bubblewrap isolation.
It runs against saved files on disk; the command sandbox does not automatically
materialize unsaved editor buffers. If any workspace buffer is dirty, validation
is disabled with the affected paths and an instruction to save or close them.
Command preview, approval, bounded output, cancellation, and receipts retain the
same core semantics as the CLI.

## Current limitations

- Gemini is the only provider wrapper installed in this beta, although the SDK
  provider boundary remains configurable.
- The extension has no inline completion, code lenses, autonomous background
  runs, browser host, or virtual-workspace support.
- Chat history is intentionally activation-scoped rather than a durable or
  searchable transcript.
- A run cannot span multiple workspace roots. Select one root when prompted.
- Validation requires saved files, a local/remote Node 24 extension host, and
  Bubblewrap on the machine running the workspace extension host.
- Applying a multi-file `WorkspaceEdit` can report a partial result if VS Code
  accepts only part of the operation; the extension never reports that as full
  success.

Support reports should include the extension version, VS Code version, local or
remote host type, the final structured error code, and redacted output-channel
messages. Never include API keys or proprietary source text.
