# Architecture

The [Phase 2 architecture](implementation/phase_02_knowledge_graph.md#b-architecture) adds scoped SQLite storage, graph construction, review and conflict handling, atomic revision publication and evidence retrieval behind the Phase 1 facade and adapter interfaces. The existing prepared provider, native PDF extraction and CLI remain usable with schema 2.0. Explicit `Pipeline.live` produces schema 2.1 only when caller-injected adapters return a matching validated manifest.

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

Provider-specific I/O is behind `LivePorts`; `SourceRequest` carries the generated lesson ID, authorised caller context and config. `SQLiteGraphStore` stores graph rows and associated records under the composite owner/lesson/revision key, rechecks integrity during a write transaction, and publishes graph, index and navigation manifest together. `GraphRetriever` uses one authorised immutable snapshot, resolves exact aliases, and follows reviewed claims under explicit traversal and evidence caps. `LiveGraphAccess` exposes only live-mode revisions through the pipeline evidence and retrieval ports. The prepared worksheet fixture is exercised through the graph store directly. Future reasoning resolves focus within a pinned revision and executes allowed operations against verified support. Browser input, playback, authentication and deployment belong to the application engineer.
