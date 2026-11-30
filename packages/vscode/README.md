# AI Code Assistant for VS Code

Desktop/workspace extension host for the public `@ai-code-assistant/core` SDK.
The editor owns presentation, credentials, context hints, and native edit APIs;
core retains orchestration, budgets, approval validation, and terminal truth.

The beta baseline is VS Code 1.146.0 or newer in the 1.x line. This matches the
verified extension-host runtime required by the Node 24 SDK. Browser/web
extensions are not supported.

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
