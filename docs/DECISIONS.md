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
