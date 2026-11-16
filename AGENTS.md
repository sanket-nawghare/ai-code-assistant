# Development workflow

- Create every phase branch from `dev`.
- Create every subphase branch from its phase branch (or its immediate parent branch when subphases are nested).
- Commit each subphase task separately; do not combine multiple task IDs in one commit.
- After completing a subphase, stop for review unless the user explicitly asks to complete the entire phase.
- Update plan checkboxes and verification evidence only after the corresponding work has been completed and checked.
