# Changelog

## 0.1.0

- Initial private editor beta.
- Added public-SDK workflows for editor context, native diff review, approved
  version-checked edits, saved-file validation, cancellation, and clean unload.
- Documented Secret Storage credentials, provider data flow, supported hosts,
  and beta limitations.
- Released through the checksum-manifested private/internal editor beta channel
  with a workflow-focused feedback template.
- Added a secure Activity Bar chat sidebar with streaming turns, context and
  source disclosures, inline approvals, cancellation, and bounded history.
- Bounded and prioritized editor context hints so many open files or diagnostics
  cannot exhaust the SDK snippet budget before repository search runs.
- Added `@file` autocomplete in sidebar chat and prioritized selected file
  references as explicit context.
- Clamped editor-buffer snippet requests at end-of-file so short open files do
  not fail with an invalid line-range error.
- Made mistaken directory-tool calls on explicit file mentions recoverable, so
  the model can retry with the file-reading tool instead of ending the run.
- Fixed sidebar approve-once and deny controls by registering pending decisions
  before rendering and acknowledging the host result in the approval card.
- Save created and updated documents after an approved apply-mode editor change,
  and report a partial failure instead of claiming an unsaved buffer succeeded.
- Label preview approvals as non-writing and apply approvals as “Apply and save”
  so the sidebar communicates the selected workflow before confirmation.
- Retain bounded user and assistant turns for follow-up requests in the current
  sidebar chat, with explicit reset on New Chat and workspace changes.
