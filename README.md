# AI Code Assistant

A host-neutral TypeScript SDK and local CLI for grounded repository questions,
reviewed text edits, and explicitly approved validation commands. The 0.1.0 MVP
uses configurable provider adapters and includes a Gemini wrapper; provider
credentials and vendor types remain outside core.

## Requirements

- Ubuntu 24.04 x86-64
- Node.js 24 or 26 and pnpm 12
- Git; Bubblewrap for validation commands
- A Gemini API key only for live model runs

## Develop and verify

```sh
corepack pnpm install --frozen-lockfile
npm run check
npm run artifacts:verify
```

Copy `.env.example` to `.env` for a live run and set `GEMINI_API_KEY`. Never
commit that file. Build and run:

```sh
npm run build
node packages/cli/dist/bin.js --workspace . "Explain the package boundaries"
```

Writes are deny-by-default. Use `--preview` to review a proposed change,
`--apply --approve` to approve the exact proposal once, and `--validate
--approve` to approve an isolated command separately. See
`packages/cli/README.md` for the operational contract and `docs/sdk-guide.md`
for SDK embedding.

## Release status

Version 0.1.0 is an internal MVP. Public distribution is not licensed until the
repository copyright holder and Apache-2.0 notice receive legal review. See
`KNOWN_LIMITATIONS.md`, `docs/compatibility.md`, and
`docs/security-and-data.md` before use.

