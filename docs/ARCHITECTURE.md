# Architecture

The [Phase 1 architecture](implementation/phase_01_core_architecture.md#b-architecture) implements the public `Pipeline` facade, separate prepared and live source dispatch, typed records, injectable source ports, source/output validation, progress reporting and diagnostics. The existing prepared provider, native PDF extraction and CLI remain usable with schema 2.0. Explicit `Pipeline.live` produces schema 2.1 only when caller-injected adapters return a matching validated manifest.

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

Provider-specific I/O is behind `LivePorts` and the prepared path remains behind the original `Provider` contract. `SourceRequest` carries the generated lesson ID, authorised caller context and configuration. `run_live` validates requested scope, model-analysis version, source identity and output limits before serialization. `StageReporter` emits stage identifiers only. Phase 2 will build data once per versioned source and publish graph/index/manifest atomically. Later reasoning resolves focus within the revision, executes allowed operations against verified evidence and handles voice turn cancellation. Browser input, playback, authentication and deployment belong to the application engineer.
