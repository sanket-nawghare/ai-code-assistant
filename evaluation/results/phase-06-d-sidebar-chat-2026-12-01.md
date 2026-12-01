# Phase 06.D sidebar chat evidence

Date: 2026-12-01  
Host: Linux x64  
Editor: VS Code 1.147.0

## Result

Pass. The extension contributes one Activity Bar container with a secure
webview view. The view uses a nonce-bound content security policy with
`default-src 'none'`; model output is appended through text nodes rather than
HTML injection. Incoming messages accept only bounded known workflow, approval,
reference, cancellation, credential, and lifecycle shapes.

The sidebar presents user and assistant turns, streaming output, progress,
context disclosure, clickable source ranges, terminal truth, stop/new-chat
controls, and approve-once/deny cards. Native editor diffs, version checks,
workspace trust, SDK approval digests, saved-file validation, and provider
boundaries remain in their existing host/core layers.

The complete repository check passed 145 tests, formatting, lint,
architecture, types, build, exports, and extension bundling. A seven-file,
54,428-byte VSIX was installed successfully into isolated extension and user
data directories; VS Code listed
`ai-code-assistant-internal.ai-code-assistant-vscode@0.1.0`.

After the packaged operator documentation was updated, the final private beta
was emitted to `.release/editor-beta/0.1.0-sidebar` with 54,897 bytes and
SHA-256 `0591aeb39b648cc40c1bca1fb15ba732d1d4b3fd4fceda853c7ff37c3574622b`.
