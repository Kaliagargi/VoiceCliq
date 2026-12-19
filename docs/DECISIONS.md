# Engineering decisions

| Decision at audit | Rationale | Follow-up |
|---|---|---|
| Use existing `pipeline` branch | User requested it and remote tip matches local branch; historical design names differ | Normal pushes, verify remote hashes after each phase |
| Preserve prepared mode as regression baseline | Current public API and exact fixtures already run | Explicit separate live ports and validation in Phase 1 |
| Keep pypdfium2 initially | Installed pinned local dependency, supports existing regression, no GPU runtime required for text | Verify geometry, rotation and render limits in Phase 5 |
| SQLite initial graph store | Local standard-library support avoids service or GPU requirement; transactions support atomic revisions | Assess scoped indices, FTS availability and contention in Phase 2 |
| Allowlisted symbolic plans | Deterministic results and bounded execution with approved operations | Compare rational/decimal representation in Phase 3 |
| OCR, vision, video, ASR and TTS via adapters | Provider choices remain replaceable and failure handling explicit | Evaluate real provider capability, cost, privacy, licensing and availability before live integration |
| Typed voice turns and optional TTS | Application can handle microphone/playback; cancellation must invalidate late results | Implement frame and lifecycle contracts in Phase 4 |
| Measure before adding embeddings or GPU models | RTX 2050 has 4 GB VRAM; the first release can use local graph and symbolic execution | Benchmark lexical/graph retrieval before selecting semantic retrieval |

Provider candidates in the design (Textract, Bedrock, Gemini, Transcribe, Polly) are proposals. No external package/model/data was downloaded during Phase 00. Future dependency decisions must compare download size, hardware requirements, licensing, accuracy, cost and integration alternatives before installation or live use.

## Phase 1 decisions

| Decision | Rationale and integration follow-up |
|---|---|
| Frozen standard-library dataclasses with explicit validators | No additional runtime dependency. JSON-ready dictionaries preserve the prepared API, while live shape validation is explicit. |
| Explicit `Pipeline.live` and `LivePorts` | Missing adapters fail on construction; prepared provider injection remains compatible with its original methods and arbitrary non-live test mode labels. |
| Caller-supplied context and generated ingestion ID | New source analysis is explicitly scoped. The authorised caller must grant read permission to the returned lesson ID in later contexts. |
| Validate manifest after adapter call | Validate source, identity and limits before return. Real graph existence and trusted evidence approval require phase 2 and concrete source adapters. |
| Structured Python logging | Stage, source type, duration and failure class only. Consumer callbacks remain independently callable. |
| No automatic source adapter retry | An adapter may have partially published state. Establish atomic revision/idempotency semantics before retries. |
| Preserve compatibility of optional navigation fields | Schema 2.1 omits unresolved optional visual fields instead of emitting null visual references. |

No additional package or model was downloaded in Phase 1. Concrete model IDs, provider credentials, deadline enforcement, licensing, cost and retention are adapter-selection responsibilities for later implementation phases.
