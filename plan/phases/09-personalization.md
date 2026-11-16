# Phase 09 — Feedback, memory, and personalization

Outcome: the assistant adapts to explicit instructions and user feedback across sessions, with inspectable preferences.  
Dependencies: Phase 05 SDK/CLI; Phase 06 only for native editor controls. Phases 07–08 are not prerequisites.  
Deliverables: feedback API, preference store/resolver, CLI controls, learning evaluations.  
Design: [Personalization and visual skill workflows](../personalization-and-workflows.md).

## 09.A — Explicit preferences and library contracts

- [ ] **P09.A.1:** Define feedback targets and schemas for ratings, corrections, user revisions, explicit remember requests, and task-only overrides. Keep unknown feedback reasons unknown.
- [ ] **P09.A.2:** Implement optional `PreferenceStore` and `PreferenceResolver` contracts with local profile/repository namespaces, provenance, revisions, deletion, and migration behavior.
- [ ] **P09.A.3:** Implement remember/list/edit/forget/export/disable operations. Explicit remember requests save directly with an acknowledgement; ordinary task instructions remain ephemeral.
- [ ] **P09.A.4:** Resolve policy, current requests, session overrides, repository preferences, user preferences, and defaults in the documented order. Preserve project toolchain constraints.

## 09.B — Learn from feedback

- [ ] **P09.B.1:** Capture feedback only from documented host/user interaction APIs, using stable response, run, and artifact references; define duplicate-submission handling.
- [ ] **P09.B.2:** Extract specific preference candidates from corrections and repeated patterns, with evidence and bounded processing cost. Avoid inferring a rule from an unexplained rating or single approved command.
- [ ] **P09.B.3:** Provide candidate acceptance/dismissal and conflict handling. Default to user acceptance for inferred durable changes; any automatic inference mode is an explicit setting with provenance and undo.
- [ ] **P09.B.4:** Implement supersession, stale preference handling, and explicit correction of an incorrect learned rule. Do not resurrect forgotten rules from old evidence.

## 09.C — Apply preferences and expose controls

- [ ] **P09.C.1:** Retrieve a bounded relevant preference set at run start, record revision IDs, and expose explanations of applied/skipped/conflicting preferences.
- [ ] **P09.C.2:** Add CLI commands and natural-language handling for remembering, inspecting, changing, and forgetting preferences; demonstrate the same behavior in the embedded host.
- [ ] **P09.C.3:** If Phase 06 has shipped, expose the same controls in VS Code. Keep the preference engine and storage out of editor-specific code.
- [ ] **P09.C.4:** Invalidate cached preferences on change/disable/delete, including pending model contexts; document historical trace retention and already-sent provider context.

## 09.D — Evaluate adaptation

- [ ] **P09.D.1:** Create at least 12 deterministic cases covering explicit memory, task-only commands, repository scope, profile separation, conflicting preferences, current overrides, deletion, disable, poor feedback, duplicate signals, provenance, and policy invariance.
- [ ] **P09.D.2:** Add at least 10 paired live-model tasks comparing baseline and personalized outputs with fixed relevant preferences. Target preference adherence in at least 8 of 10 tasks while retaining all existing mandatory correctness gates.
- [ ] **P09.D.3:** Measure candidate precision on labeled feedback; require at least 90% precision on the agreed candidate set before enabling optional automatic promotion. Record sample size and keep explicit-only mode available.
- [ ] **P09.D.4:** Publish the supported preference categories, learning limits, evaluation evidence, and examples of recovery from an incorrect learned preference.

## Exit gate

- “Remember this preference” changes relevant future-session behavior, while a task-only instruction does not alter durable defaults.
- All deterministic scope, override, delete, disable, and isolation cases pass. Repository content cannot author user memories.
- A user can inspect why a rule exists, revise it, and prevent future application; generic preferences do not change operation authorization.
- Personalized tasks meet the agreed adherence threshold without failing existing correctness or safety gates.
- CLI and embedded applications access the same capability without a hosted service or model weight training.
