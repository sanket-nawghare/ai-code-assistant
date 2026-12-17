# Supported MVP workflow

1. Select one local Git worktree and ask a repository question. The assistant
   discovers eligible files, assembles bounded context, and returns versioned
   path/range references.
2. For a change, request preview mode. Review the rationale, exact operations,
   unified diff, paths, and base versions. Denial or no response writes nothing.
3. Apply only by approving that immutable proposal once. The workspace adapter
   rechecks containment, policy, content versions, and the dirty worktree before
   staging and committing the filesystem operations.
4. Optionally request validation. Review and separately approve the exact
   command/arguments/cwd. It runs in Bubblewrap with no network, minimal
   environment, bounded output/time, and discarded sandbox changes.
5. Inspect the terminal result, per-operation receipts, references, warnings,
   and validation status. `not-run` is not a pass.
6. If interrupted, reconcile first and explicitly approve one recovery action.
   Recovery never replays the model call or overwrites newer user content.

Unsupported capability, stale content, missing isolation, exhausted budgets,
and uncertain effects stop with typed results rather than weakened policy.

