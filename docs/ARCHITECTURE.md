# Architecture

The [Phase 3 architecture](implementation/phase_03_neurosymbolic_reasoning.md#b-architecture) implements checked symbolic reasoning on the scoped SQLite graph behind the Phase 1 facade and adapter interfaces. The existing prepared provider, native PDF extraction and CLI remain usable with schema 2.0. Explicit `Pipeline.live` produces schema 2.1 only when caller-injected adapters return a matching validated manifest.

Target dependency flow:

```mermaid
flowchart TD
    API[Python facade and typed contracts] --> ORCH[Pipeline orchestration]
    ORCH --> PDF[PDF adapters]
    ORCH --> VIDEO[YouTube adapter]
    ORCH --> GRAPH[Scoped graph and retrieval]
    ORCH --> REASON[Intent and symbolic reasoning]
    ORCH --> VOICE[Voice sessions and transcription]
    PDF --> GRAPH
    VIDEO --> GRAPH
    VOICE --> REASON
    REASON --> GRAPH
    REASON --> OUT[Verified Answer and speech text]
```

Provider-specific I/O is behind `LivePorts`; `SourceRequest` carries the generated lesson ID, authorised caller context and config. `SQLiteGraphStore` stores graph records under the composite owner/lesson/revision key and publishes the graph, index and navigation manifest transactionally. `GraphRetriever` resolves exact aliases and follows reviewed claims under explicit caps. `ReasoningEngine` validates the injected IntentPort output, binds selected entities and exact parameters, compiles a restricted plan, revalidates and executes it against accepted graph evidence, then independently recomputes the answer. `TurnStateStore` retains bounded scoped semantics and idempotent terminal answers, and cancels stale work without changing prior successful memory. `LiveGraphAccess` and `Pipeline.ask_detailed` verify actual source citations. The prepared worksheet reasoner is exercised directly on prepared graph revisions; live-mode tests use synthetic graphs and mock intent candidates. Voice capture, playback, authentication and deployment belong to the application engineer.
