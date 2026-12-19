# Implementation status

Baseline `afdf130`, target branch `pipeline`. Prepared mode remains the regression baseline. Status reflects observed implementation and tests, independently of provider availability.

| Phase | Status | Exit gate and dependencies |
|---|---|---|
| 0 Repository audit | IMPLEMENTED | Inventory, six passing regression tests, audit and tracking documentation. |
| 1 Core architecture | MOCK_TESTED | Typed records, explicit configuration and live ports, structural/source validation, progress and diagnostics. 67 tests passed, including six legacy regressions. Source adapters exercised with mocks; live verification pending. Local commits await push approval. |
| 2 Knowledge graph | IMPLEMENTED | Scoped SQLite graph, reviewed evidence/claims, atomic immutable publication, prepared worksheet graph, bounded retrieval and live graph boundary. 112 tests passed; source adapters and real inference remain pending. Local commits held with Phase 1. |
| 3 Neuro-symbolic reasoning | MOCK_TESTED | Checked intent boundary, scoped bindings, exact decimal quadratic evaluation/comparison/extrema, table and graph relations, verified citations, conversation memory and cancellation. 148 tests passed. Local deterministic adapter and synthetic mocked neural candidates tested; real neural provider pending. Local commits held. |
| 4 Voice interaction | MOCK_TESTED | Typed PCM and event contracts, optional endpoint, streaming ASR and final-only reasoning, cancellation, replay and optional TTS fallback. 171 tests passed. Real ASR/TTS pending. All commits held locally. |
| 5 PDF processing | NOT_STARTED | Native, mixed and scanned page handling, geometry and graph publication; mock and live adapters separately. |
| 6 YouTube processing | NOT_STARTED | Public URL analysis, timed evidence, gap decisions and graph publication; supported provider access required for live checks. |
| 7 Learning intelligence | NOT_STARTED | Scoped retrieval, source pairing, practice and memory. |
| 8 Evaluation | NOT_STARTED | Unseen data, metrics, costs, failure recovery and performance. |
| 9 Handoff | NOT_STARTED | End-to-end regression, examples, commands, integration guide and measured readiness. |

Existing deterministic prepared code remains covered by the six baseline unit tests and expanded contract, graph and reasoning coverage. No external AI provider has been exercised. See [Phase 3 report](implementation/phase_03_neurosymbolic_reasoning.md) for the local implementation and tests. See [Phase 4 report](implementation/phase_04_voice_pipeline.md) for voice coverage; Phase 5 remains pending at the phase checkpoint.
