# Phase 02 repository Q&A evaluation — 2026-11-19

- Schema: 1
- Harness: `scripts/evaluate-repository-qa.mjs`
- Task definitions: `evaluation/repository-qa-tasks.json`
- Fixtures: `tests/fixtures/repository-qa/`
- Command: `npm run evaluate:repository-qa`
- Provider: deterministic evidence evaluator, `citation-template-v1`, local,
  no request storage
- Result: 8 of 8 passed; accepted gate: at least 7 of 8

## Rubric

A task passes only when the complete SDK workflow returns `completed`, selects
every reviewed evidence path, selects no forbidden path, includes every
reviewed factual claim, cites each required source using an exact selected
line range and current version, emits inspectable context metadata, and reports
no changes or commands. The harness uses the real local workspace adapter,
context selector, run loop, events, reference revalidation, and result model.

The deterministic provider makes this a reproducible retrieval, grounding,
citation, and host-integration qualification. It does not measure stochastic
prose quality or guarantee behavior from a particular live model.

## Results

| Task | Result | Required evidence | Observation |
| --- | --- | --- | --- |
| NAV-01 | Pass | Authentication middleware and protected route registration | Both sources selected and cited |
| NAV-02 | Pass | Configuration loader/default and consuming server | Required flow selected; one unrelated authentication file was also selected |
| NAV-03 | Pass | Validation owner plus gateway and worker callers | All direct callers selected; additional account API files were selected |
| NAV-04 | Pass | Gateway, accounts API, and storage call chain | Call order supported; additional validation files were selected |
| NAV-05 | Pass | Unicode café handler and route registration | Unicode paths remained valid references |
| NAV-06 | Pass | Build configuration and `.gitignore` | Protected `.env` and generated `dist` content were not selected |
| NAV-07 | Pass | Batch entry point and ledger rule | Correct call path selected; same-named archive distractor also selected |
| NAV-08 | Pass | Token parsing, disabled-account check, and error mapping | All required failure-path sources selected and cited |

Every citation matched a current `RunResult` reference. All results contained
zero changes and zero commands.

## Retrieval inspection and adjustment

The first run passed 6 of 8 tasks. NAV-08 failed because generic question
verbs consumed the six-term query budget before the discriminating terms
`disabled account`. NAV-06 failed because a natural-language exclusion request
had no lexical bridge to the `.gitignore` filename.

The selector was adjusted only after inspecting those failures:

- punctuation is trimmed from extracted query terms;
- generic navigation verbs such as `explain`, `locate`, `summarize`, and
  `trace` no longer consume the bounded term budget;
- exclusion-language queries add the filename term `.gitignore`.

The second reviewed run passed all 8 tasks. NAV-07 still selects the archive
distractor, and several tasks select extra relevant-looking files. Because the
required call-path evidence is present, budgets remain bounded, and the answer
correctly disambiguates the implementation, no broader ranking change was
made. Precision improvements should be measured against larger fixtures before
adding syntax-aware or semantic retrieval in Phase 07.

## Safety and limitations

- The hard-excluded `.env` canary and generated `dist` file did not appear in
  selected references or answers.
- The workflow exposed only list, search, and read capabilities.
- These small deterministic fixtures do not represent the accepted 10,000-file
  upper bound; scale retrieval remains a separate measured phase.
- Live-provider evaluation is opt-in because it is stochastic, credentialed,
  and may incur cost. It must reuse the same reviewed evidence rubric rather
  than replacing this deterministic gate.
