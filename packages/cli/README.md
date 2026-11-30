# `@ai-code-assistant/cli`

Thin terminal host for the public core API. Importing the package does not start the CLI or read environment variables.

## Command and configuration

```text
ai-code-assistant [options] <question>
ai-code-assistant --prompt <question> [options]
ai-code-assistant --recover <recovery-id-or-digest> --approve [options]
```

Run `ai-code-assistant --help` for the complete option list. Configuration
precedence, from highest to lowest, is command-line flags, process environment,
the selected `--env-file` (default `.env`), then built-in defaults. The current
directory is the default workspace; `--workspace` changes it. Prompt text is
accepted either positionally or through `--prompt`, never both.

The command loads `.env` from the working directory by default. Set
`AI_CODE_ASSISTANT_PROVIDER=gemini`, `GEMINI_API_KEY`, and optionally
`AI_CODE_ASSISTANT_MODEL`. Use `--json` for newline-delimited event and result
records.

`--provider`/`AI_CODE_ASSISTANT_PROVIDER` selects an installed provider wrapper;
0.1.0 includes `gemini`. `--model`/`AI_CODE_ASSISTANT_MODEL` selects its model.
`GEMINI_API_KEY` has no command-line form so it is less likely to enter shell
history or process listings. Keep it in the process environment, a
permission-restricted env file, or a host credential store. It is never written
to sessions or passed to validation commands.

## Output modes

Human-readable output is the default. `--json` emits newline-delimited JSON:
zero or more `{ "kind": "event", "event": ... }` records followed by exactly
one `{ "kind": "result", "result": ... }` record. Diagnostics that prevent a
run from starting are written as one structured error record on stderr. The
schema version inside events/results, rather than display text, is the machine
compatibility surface.

## Reviewed editing and validation

Editing is explicit and deny-by-default:

- `--preview --approve <prompt>` renders the exact create/update/delete proposal
  and records approval without writing.
- `--apply --approve <prompt>` applies the reviewed proposal after all base
  versions and paths pass preflight. Omitting `--approve`, or passing `--deny`,
  returns a denied result and performs no write.
- `--recover <recovery-id-or-digest> --approve` reconciles and reverts only an
  interrupted change. Recovery does not invoke a model provider or require its
  credentials, but it does require explicit approval.
- `--validate --approve <prompt>` lets the model suggest a validation command
  from inspected project configuration, displays the exact shell-free command,
  and runs it in the local Bubblewrap executor only after approval.
- `--apply --validate --approve <prompt>` enables the full reviewed
  change/apply/validate loop. Each proposed patch and each command produces a
  distinct approval request; the flag answers each displayed request once.

The alpha supports bounded UTF-8 text-file create, full-content update, and
delete operations under the selected workspace. It preserves unrelated files,
rejects protected/binary/stale/symlink-conflicted targets, journals multi-file
progress without claiming cross-file atomicity, and refuses recovery over newer
user content. It does not run tests, formatters, builds, or other execution-based
validation unless `--validate` is present. Validation runs with no network, a
minimal environment, a disposable workspace overlay, bounded redacted output,
and process-tree termination. Unsupported hosts fail closed. Results distinguish
`passed`, `failed`, and `not-run` and include the approved command and bounded
evidence.

With no editing/recovery/validation flag, the policy is read-only. `--preview`
can propose but cannot write. `--apply` permits only the exact approved proposal.
`--validate` permits only an exact approved, shell-free command. `--approve`
answers each displayed request once; `--deny` explicitly rejects it; omitting
both denies effects. These flags do not establish standing authority.

Use `--workspace <path>` to select the repository. Session persistence remains
off by default; `--session-dir <path>` enables the optional local, checksummed
JSONL store. When the state directory is inside the selected repository, the
CLI excludes it from repository context. Filesystem backups are outside the
CLI's deletion guarantees.

The CLI creates no global configuration directory. With no `--session-dir`,
history is memory-only and disappears on exit. A relative session directory is
resolved from the current directory. When it is beneath the selected workspace,
the CLI excludes it from model context. The recommended local location is
`.ai-code-assistant/sessions`, which is ignored by this repository template.
Command sandboxes and staging areas are temporary and are removed after the
run. Provider-side processing is governed by the configured provider tier even
though the Gemini wrapper sends `store: false`.

## Exit status

Exit statuses are stable: `0` success, `1` run failure, `2` usage or
configuration error, `3` authentication error, `4` provider failure, and `130`
interruption.

Usage/configuration includes invalid flags, unsupported provider selection, and
missing required local capabilities. Authentication and provider statuses are
separate so automation can distinguish credential repair from a transient
service failure. A completed run may still report validation as `failed` or
`not-run`; inspect the JSON result rather than inferring validation from exit 0.
