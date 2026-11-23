# `@ai-code-assistant/cli`

Thin terminal host for the public core API. Importing the package does not start the CLI or read environment variables.

The command loads `.env` from the working directory by default. Set
`AI_CODE_ASSISTANT_PROVIDER=gemini`, `GEMINI_API_KEY`, and optionally
`AI_CODE_ASSISTANT_MODEL`. Use `--json` for newline-delimited event and result
records.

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

Use `--workspace <path>` to select the repository. Session persistence remains
off by default; `--session-dir <path>` enables the optional local, checksummed
JSONL store. When the state directory is inside the selected repository, the
CLI excludes it from repository context. Filesystem backups are outside the
CLI's deletion guarantees.

Exit statuses are stable: `0` success, `1` run failure, `2` usage or
configuration error, `3` authentication error, `4` provider failure, and `130`
interruption.
