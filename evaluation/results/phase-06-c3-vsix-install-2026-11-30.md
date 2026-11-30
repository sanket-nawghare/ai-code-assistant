# Phase 06.C.3 VSIX packaging and install evidence

Date: 2026-11-30  
Host: Linux x64  
Editor: VS Code 1.147.0 (`8a14f0cc1b08d531eb83255ea3764ae22aa932b5`)

## Result

Pass. `npm run extension:package -- /tmp/ai-code-assistant-vscode-0.1.0.vsix`
produced a 49,386-byte VSIX containing only the manifest, content-types file,
README, changelog, package manifest, and bundled extension entry point. The
artifact SHA-256 was
`011dd0e79b3cca29655a260fe7b7ea0a36cb2344b372277006a56637571b12c6`.

The artifact installed successfully with `code --install-extension` while both
`--extensions-dir` and `--user-data-dir` pointed to new isolated directories
under `/tmp/ai-code-assistant-vscode-clean`. Listing that profile returned:

```text
ai-code-assistant-internal.ai-code-assistant-vscode@0.1.0
```

No repository `.env` file or workspace credential was included in the archive.
Credential setup, provider data flow, supported host types, saved-file
validation behavior, and current limitations are documented in the packaged
README.
