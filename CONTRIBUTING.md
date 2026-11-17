# Contributing

## Prerequisites

- Use the Node.js version in `.node-version`. The supported development range is Node.js 24–26.
- Use the exact pnpm release declared by `packageManager` in `package.json`. Corepack can resolve that version with `corepack pnpm`.

## Local workflow

From the repository root:

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm check
```

`pnpm check` is the required contributor workflow. It verifies formatting, lint rules, strict TypeScript project references, deterministic tests, and a clean build. Individual commands are available while iterating:

| Command                   | Purpose                                                |
| ------------------------- | ------------------------------------------------------ |
| `pnpm format`             | Apply the repository formatter.                        |
| `pnpm format:check`       | Check formatting without changing files.               |
| `pnpm lint`               | Run static lint rules.                                 |
| `pnpm architecture:check` | Enforce allowed workspace dependency directions.       |
| `pnpm typecheck`          | Check all TypeScript projects without emitting output. |
| `pnpm test`               | Run credential-free deterministic tests.               |
| `pnpm build`              | Emit ESM JavaScript, declarations, and source maps.    |
| `pnpm exports:check`      | Import package roots from their built artifacts.       |

Tests required by `pnpm check` must not call a live provider or read provider credentials. Credentialed synthetic provider checks remain explicit, separately budgeted commands.

Commit one plan task ID at a time. Create phase branches from `dev`, create subphase branches from their phase parent, and stop after each subphase for review.
