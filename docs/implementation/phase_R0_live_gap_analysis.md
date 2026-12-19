# Phase R0 — Live-inference gap analysis (reopening audit)

Date: 2026-12-19. Branch `pipeline`, local tip `0e23ca8`, remote `origin/pipeline` at `8e95fa3` (local commits for Phases 1–7 have never been pushed).

## Scope and limits of this audit

Read: README.md, .env.example, requirements.txt, docs/IMPLEMENTATION_STATUS.md, DECISIONS.md, FUNCTION_REGISTRY.md (header), phase reports 00–07, all modules under `pipeline/`, `.git` refs and reflog.

Not yet done, and why:

- **`DrishtiAI_Live_Pipeline.md` (design document) was not found in the repository folder.** The requirement list below is reconstructed from the Phase 00 audit, which cites that document, plus the reopening brief. The exact exit criteria need to be checked against the original once it is supplied.
- `git status`, the test suite and dependency checks could not run yet because the shell on the development machine was still being provisioned. Uncommitted-work status is therefore **unverified**. No repository file has been modified.

## Headline finding

**No concrete AI/ML model or external AI service is integrated anywhere in the package.**

Evidence:

1. `requirements.txt` contains only `pypdfium2==5.6.0`. No module imports an HTTP client, cloud SDK, or ML runtime (checked against every `import` in `pipeline/`).
2. Every model-dependent boundary is a `typing.Protocol` with no implementing class outside tests:

| Port (file) | Purpose | Concrete implementation |
|---|---|---|
| `IntentPort` (ports.py) | Neural intent → `IntentCandidate` | Only `RuleIntentProvider`, a regex grammar (reasoning/intent.py:265) |
| `SpeechRecognitionPort` (ports.py) | Streaming ASR | None |
| `SpeechSynthesisPort` (ports.py) | TTS | None |
| `VisualAnalysisPort` (ports.py) | Crop → visual evidence | None |
| `OCRPort` (live/pdf.py:323) | OCR spans for crops | None |
| `FigurePort` (live/pdf.py:327) | Figure/graph/table interpretation | None |
| `ReviewPort` (live/pdf.py:331) | Approve candidates | None |
| `VideoObservationPort` (live/video_records.py:193) | YouTube metadata + multimodal windows | None |
| `VideoReviewPort` (live/video_records.py:201) | Approve video facts | None |
| `SilenceVerificationPort` (live/video_records.py:208) | Narration gap check | None |
| `SemanticScorer` (graph/search.py:75) | Optional semantic rerank | None |

3. The prepared path is fully hardcoded: `providers.Prepared` matches one YouTube ID (`OU3XJsNX6HI`), matches the bundled PDF by exact bytes, returns fixed description strings and fixed tutor answers for four phrasings. `graph/fixtures.py` builds a predefined worksheet graph with logical, not measured, anchors.

The existing documentation is honest about this (phases 3–7 are marked MOCK_TESTED and each report states real providers are pending). The gap is implementation, not misreporting, with one exception: Phase 2 is marked IMPLEMENTED although its only populated graph is the predefined fixture.

## Status by requirement

| Phase | Requirement | Actual code | Status |
|---|---|---|---|
| 1 | Typed contracts, config, ports, validation | contracts.py, config.py, ports.py, validation.py | IMPLEMENTED_LOCAL |
| 1 | Startup validation of credentials/model IDs | Model ID fields only checked non-blank; no credential checks | NOT_IMPLEMENTED |
| 2 | Scoped SQLite graph, revisions, publication | graph/store.py, schema.py, integrity.py | IMPLEMENTED_LOCAL |
| 2 | Graph populated from real extracted content | Only `build_prepared_worksheet` fixture; live PDF/video paths depend on missing adapters | MOCK_TESTED |
| 2 | Bounded lexical retrieval | graph/search.py | IMPLEMENTED_LOCAL |
| 3 | Neural intent provider (LLM) | Port + validator only; regex `RuleIntentProvider` | INTERFACE_ONLY |
| 3 | Deictic references, follow-ups, ambiguity | resolution.py, memory.py (deterministic) work on rule/mock candidates | MOCK_TESTED |
| 3 | Symbolic plan, exact arithmetic, verification, citations | plans.py, rules.py, grounding.py | IMPLEMENTED_LOCAL (non-ML by design) |
| 3 | Unseen questions/equations through a real model | Never run | NOT_IMPLEMENTED |
| 4 | Audio validation, assembly, math-speech normalisation | voice/audio.py, asr.py | IMPLEMENTED_LOCAL |
| 4 | Real ASR | Port only | INTERFACE_ONLY |
| 4 | Real TTS | Port only; text fallback works | INTERFACE_ONLY |
| 4 | Recorded human speech tests | None; tests feed generated transcript events | NOT_IMPLEMENTED |
| 5 | Native text + glyph geometry (PDFium) | live/pdf.py | IMPLEMENTED_LOCAL |
| 5 | Scanned/OCR text | OCRPort only | INTERFACE_ONLY |
| 5 | Equations, graphs, tables, diagrams, labels | FigurePort only | INTERFACE_ONLY |
| 5 | Review of model claims before publication | ReviewPort only; test reviewers | MOCK_TESTED |
| 5 | Unseen PDFs | Only bundled curves.pdf exercised | NOT_IMPLEMENTED |
| 6 | YouTube metadata resolution | Port only | INTERFACE_ONLY |
| 6 | Multimodal window observation | Port only | INTERFACE_ONLY |
| 6 | Window planning, alignment, past-only temporal reads | live/video.py, video_graph.py, reasoning | IMPLEMENTED_LOCAL (on mock observations) |
| 6 | Real video analysis on unseen videos | Never run | NOT_IMPLEMENTED |
| 7 | Concept selection, practice templates, private rubric, deterministic grading, pairing | learning/* | IMPLEMENTED_LOCAL on fixture/mock graphs |
| 7 | Practice from real extracted evidence | Blocked on Phases 5/6 | BLOCKED (dependency) |
| 7 | Semantic retrieval | Optional port, no scorer; not yet shown to be needed | NOT_IMPLEMENTED (deferred by design rule) |
| 8 | Evaluation | Not started | NOT_IMPLEMENTED |
| 9 | End-to-end handoff | Not started | NOT_IMPLEMENTED |

No requirement is LIVE_INTEGRATED or LIVE_VERIFIED.

## Phases to reopen

3, 4, 5, 6 (missing concrete adapters), 2 (graph never populated from real extraction), 7 (depends on 5/6 output). Phases 8 and 9 stay blocked until 3–6 pass live gates.

## Missing concrete integrations (build list)

1. Neural intent adapter implementing `IntentPort` (structured JSON output, bounded graph glossary as context).
2. ASR adapter implementing `SpeechRecognitionPort` (PCM → partial/final segment dicts).
3. TTS adapter implementing `SpeechSynthesisPort` (optional).
4. OCR adapter implementing `OCRPort`.
5. Figure/equation/table adapter implementing `FigurePort` (and `VisualAnalysisPort`).
6. Video metadata + observation adapter implementing `VideoObservationPort`.
7. Review policy adapters for `ReviewPort` / `VideoReviewPort` (see decision below).
8. `SilenceVerificationPort` adapter (can be derived from ASR/caption timing).
9. Credential/startup validation and a real-inference test suite kept separate from the fast unit suite.

## Decisions required from the owner

- Provider selection (comparison below).
- Spending authorisation and a cap for billable APIs.
- Approval to download packages/model weights.
- Review policy: model output can never self-approve. Either a human reviewer approves, or a second independent check (e.g. symbolic consistency against native text) approves only machine-verifiable claims and leaves the rest `proposed`.
- Test data: recorded human speech, unseen PDFs and YouTube URLs.
- Push authorisation for `origin/pipeline`.
