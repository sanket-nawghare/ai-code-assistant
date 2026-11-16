# Phase 07 — Scale, retrieval, and model flexibility

Outcome: targeted improvements supported by baseline measurements.  
Dependencies: Phase 05 plus recorded performance or quality gaps; coordinate API changes with Phase 06.  
Deliverables: only the improvements justified by benchmarks and actual integration needs.

## 07.A — Improve context retrieval

- [ ] **P07.A.1:** Categorize failed tasks: missing symbols, cross-file relationships, context overflow, stale content, or poor ranking.
- [ ] **P07.A.2:** Add language-aware symbol extraction only for selected languages where it improves measured tasks.
- [ ] **P07.A.3:** Add incremental local indexing if repeated scanning is a bottleneck. Define invalidation, branch changes, deletes, ignores, cache versioning, and eviction.
- [ ] **P07.A.4:** Evaluate hybrid/semantic retrieval against the lexical baseline before adopting embeddings. Document any extra provider disclosure and storage cost.
- [ ] **P07.A.5:** Recheck exclusions and current file versions after retrieval; stale index entries cannot bypass policy or authorize changes.

## 07.B — Improve efficiency and provider portability

- [ ] **P07.B.1:** Profile repeated reads, context duplication, provider latency, and memory use; optimize the dominant measured bottleneck.
- [ ] **P07.B.2:** Add bounded caches keyed by workspace/content versions and configuration, with clear invalidation and deletion behavior.
- [ ] **P07.B.3:** Add a second provider or local-model adapter only when demanded; run the provider contract suite and capability-specific evaluations.
- [ ] **P07.B.4:** Evaluate model selection and context compaction against correctness and cost. Preserve approval, constraint, and evidence metadata across compaction.
- [ ] **P07.B.5:** Keep any fallback provider explicit because it changes where code may be sent. Never silently redirect private context.

## 07.C — Introduce an extension surface carefully

- [ ] **P07.C.1:** Identify concrete external-tool integration use cases before exposing a general plugin interface.
- [ ] **P07.C.2:** Define versioned tool schemas, capability declarations, trust levels, limits, and approval behavior through the same dispatcher.
- [ ] **P07.C.3:** Document that loading in-process third-party code grants process privileges; use a separate process/isolation boundary for untrusted plugins.
- [ ] **P07.C.4:** Add contract tests proving custom tools cannot bypass the supported policy/approval interface, and define the limits of that guarantee.

Phase 10 uses these contracts to compose skills. Include typed input/output metadata and implementation/version references so tools can be wrapped as workflow nodes. This subphase can be scheduled after Phase 05 independently of retrieval work in 07.A–B when the visual workflow feature is prioritized. The skill registry, graph runtime, and canvas are implemented in [Phase 10](./10-skill-workflows.md).

## Exit gate

- Each shipped improvement has a before/after evaluation showing benefit on declared workloads without failing safety gates.
- Cache/index lifecycle, privacy, and compatibility are documented and tested.
- Existing CLI and editor workflows remain compatible or have a documented migration.
- Unjustified capabilities remain deferred; completing this phase does not require implementing every candidate optimization.
