# MVP 0.1.0 maintainer pilot — 2026-11-30

## Participants and scope

The initial pilot was operated locally by the repository maintainer with this
assistant as the release operator. It used the supported Linux/Node 24 host and
fresh Node 26/Ubuntu-compatible containers. No external user repository or
credential was used.

## Installation and workflow

1. Built six package tarballs from a clean TypeScript build.
2. Installed all tarballs without scripts into a new npm project outside the
   monorepo; imported the SDK contract/schema and executed packaged CLI help.
3. Ran the public embedded-host lifecycle with delayed approval and denial.
4. Ran the editor-host workflow with an unsaved versioned snapshot, reviewed
   diff, asynchronous approval, and a non-writing preview receipt.
5. Ran CLI read-only, deny-by-default editing, exact approved apply, approved
   isolated validation, conflict, cancellation, and explicit recovery cases.
6. Repeated the complete deterministic release suite: 122/122 tests passed.

The clean consumer command is `npm run artifacts:verify`; the end-to-end host
and CLI workflows are part of `npm run check` and import public package roots.

## Pilot findings and prioritized issues

| Priority | Finding | Disposition |
| --- | --- | --- |
| P0 before public release | Copyright/license notice and npm scope ownership are unreviewed | Open; internal-only release gate enforced |
| P1 | Short live output could be consumed by model thinking and falsely appear successful | Fixed with exact output gate and minimal thinking; 3/3 rerun passed |
| P1 | Fresh CI build missed two project dependency references | Fixed; clean builds and packed install pass |
| P2 | A PID-1 shell in a container did not reap cancelled zombie children | Documented requirement for a normal init/`--init`; supported run passes |

No unresolved P0/P1 functional or safety defect blocks the private/internal
pilot artifact. The two open publication items explicitly block a public
registry or source release and are not silently downgraded.
