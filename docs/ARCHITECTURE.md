# Architecture

Detailed current and target diagrams are in the [phase 00 audit](implementation/phase_00_audit.md#b-architecture). The code currently implements the public `Pipeline` facade, synchronous source parsers, prepared provider protocol, worker assembly and CLI.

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

Keep provider-specific I/O behind injected interfaces and the prepared path behind the existing Provider contract. Build data once per versioned source; publish graph/index/manifest atomically. Resolve focus within that revision and enforce scope on every graph read. The reasoning layer executes an allowlisted operation plan and only receives verified evidence. Voice sessions bind frozen focus and drop late events after cancellation. Browser input, playback, authentication and deployment belong to the application engineer.
