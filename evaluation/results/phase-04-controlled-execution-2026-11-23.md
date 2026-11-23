# Phase 04 controlled-execution evidence — 2026-11-23

## Result

The deterministic Phase 04 behavior gate passes. `npm run check` completed all
format, lint, architecture, type, test, build, and package-export checks. Node's
test runner reported all 23 test files passing.

The first complete public-SDK workflow is exercised in
`packages/core/test/validation-loop.test.mjs`: repository context → proposed
patch → exact approval → application → configured validation proposal → exact
approval → bounded isolated execution evidence → one separately approved repair
after failure → passing rerun → evidence-based summary. The CLI exercises the
same command contracts through `--validate`; the embedded host continues to
drive approvals, events, cancellation/lifecycle, and results without terminal
I/O.

## Product acceptance mapping

| Scenario | Deterministic evidence |
| --- | --- |
| Repository question | Repository Q&A evaluation and core tool-loop tests return current path/line references with no change or command. |
| Small fix | Change, editing-preview, workspace, and validation-loop tests apply only the exact approved proposal and preserve unrelated content. |
| Denied operation | Core and CLI denial tests show no write/execution and no second model/tool attempt. |
| Validation failure | Validation-loop and executor tests retain nonzero exit, stderr/stdout, isolation, and typed failed status without false success. |
| Concurrent change | Workspace and CLI tests reject stale target versions and preserve the newer user content. |
| Cancellation | Core run cancellation plus local-executor timeout/cancel/dispose tests record cancellation and leave no tracked process tree. |
| Embedded host | The packaged example uses only public SDK methods/events and asynchronous host approval, with no stdin/stdout dependency. |
| Untrusted content | Context, command, provider, workspace, and executor tests mark repository/output data untrusted, exclude secret environment keys, keep injection-like arguments literal, block shell/network execution, and redact configured values. |

## Edge and containment checks

- Nonzero exit, timeout/hanging tree, large/truncated output, stdout/stderr,
  injection-like literal arguments, minimal environment, unsupported isolation,
  cancellation, disposal, and interrupted-execution reconciliation are covered.
- Every patch and command has a distinct run-bound approval. Denial is terminal;
  identical no-progress command retries are rejected; a rerun becomes eligible
  only after an approved patch is applied.
- Network access, shell parsing, dependency installation, deployment, and Git
  publishing are not advertised capabilities. Bubblewrap absence or insufficient
  isolation fails closed.
- The accepted bounded-edit behavior cases cover preview/no-write, exact apply,
  create/update/delete validation, conflict, unrelated dirty content, partial
  journaling, recovery, and deny-by-default. Failure/recovery behavior covers
  stale content, nonzero validation, process-tree cancellation, and adversarial
  untrusted content. Model-scored release repetitions remain part of Phase 05
  hardening; this record does not claim stochastic provider quality.

## Command

```text
npm run check
```

Observed outcome: 23/23 test files passed; package root exports resolved from
built artifacts.
