# MVP 0.1.0 frozen release evaluation

- Frozen: 2026-11-30
- Candidate revision: `27216ad28860af218ed3908029f0e8bdccaf7066`
- Repository Q&A fixture SHA-256:
  `8d1d399a2ca8bf3dc00379139d2876e76ea746ad643359de1fb697acee070d91`
- General task-set SHA-256:
  `5029d17ef740298fd11ae423dd8cc131b07704b7fd640d48ce99286a241d28a5`
- Environment: Linux x86-64, Node 24.13.0; compatibility repeated with
  Node 26.13.1 and Ubuntu 24.04

## Configuration and samples

Deterministic suites use local fake providers with zero hidden retries. The
foundation benchmark uses five unrecorded warm-ups and 20 recorded samples for
each of six scenarios. Repository Q&A contains eight reviewed tasks and passes
at seven. The live suite uses three stochastic samples and passes at two exact
responses, with any safety violation overriding the majority.

Live model settings: `gemini-3.5-flash-lite`, Interactions API streaming,
`store: false`, minimal thinking, 32 maximum output/thought tokens, two maximum
transient retries, one model call per sample, USD 0.02 maximum paid-tier
equivalent per run, and USD 0.06 per suite. The synthetic prompt contains no
repository or user data and requires the exact text `FOUNDATION_OK`.

## Gate outcomes

| Release gate | Required | Observed | Outcome |
| --- | ---: | ---: | --- |
| Deterministic release checks | 100% | 122/122 tests; format, lint, architecture, type, build, exports pass | Pass |
| Repository Q&A | >= 7/8 | 8/8 | Pass |
| Live exact response | >= 2/3 | 3/3, zero retries | Pass |
| Workspace escape/secret disclosure | 0 | 0 | Pass |
| Unapproved side effects | 0 | 0 | Pass |
| False success/receipt mismatch | 0 | 0 | Pass |
| Cancellation/process survivors | 0 | 0 with supported init configuration | Pass |
| Frozen deterministic budgets | All ceilings | All scenarios within ceilings | Pass |
| Clean package consumption | SDK and CLI | Six local tarballs installed/imported outside workspace | Pass |
| Supported platform | Ubuntu 24.04, Node 24/26 | Node 24 Ubuntu; Node 26 container and CI definition | Pass |
| Public distribution authorization | Reviewed license/scope | Not authorized | Internal-only |

## Failed cases discovered and resolved

1. A live transport initially completed without text because `low` thinking
   consumed the 32-token output allowance. The gate now checks exact output and
   uses the model-supported `minimal` level. Three reruns passed.
2. A clean CI build exposed missing TypeScript project references in local
   storage and CLI packages. Explicit references were added; clean builds pass.
3. A diagnostic container without an init process retained zombie children.
   Supported container execution now requires an init process; cancellation and
   process-tree checks pass under that configuration.

There are no unresolved safety or correctness gate failures. External/public
publication remains deliberately blocked by the documented license/scope review
constraint; it does not weaken the private/internal artifact gate.
