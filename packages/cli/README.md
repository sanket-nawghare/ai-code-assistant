# `@ai-code-assistant/cli`

Thin terminal host for the public core API. Importing the package does not start the CLI or read environment variables.

The command loads `.env` from the working directory by default. Set
`AI_CODE_ASSISTANT_PROVIDER=gemini`, `GEMINI_API_KEY`, and optionally
`AI_CODE_ASSISTANT_MODEL`. Use `--json` for newline-delimited event and result
records.

Exit statuses are stable: `0` success, `1` run failure, `2` usage or
configuration error, `3` authentication error, `4` provider failure, and `130`
interruption.
