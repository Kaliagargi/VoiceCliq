# Data contracts

## Existing schema 2.0

`contracts/runtime_pdf.json` and `contracts/runtime_youtube.json` are output examples. `contracts/pdf.json` and `contracts/youtube.json` provide prepared visual parameters. Lesson IDs are random per run. The CLI and `Pipeline` facade return JSON-serializable dictionaries.

| API / record | Current shape |
|---|---|
| `pdf(path or bytes)` | Lesson dict with schema/analysis version, language, mode, lesson_id, source_type, page_count, pages, visuals, notice |
| `youtube(url)` | Lesson dict with shared metadata, video_id, duration_ms (currently null), moments, skipped, visuals, notice |
| `ask(lesson, item_id, question)` | `{answer: str or null, uncertain: bool, citations: list}` |
| `practice(lesson, item_id)` | `{prompt, answer_key, citation}` or null; protect private key in consuming application |
| PDF location | `{page: 1-based int, block_id: str}` |
| Video location | `{time_ms: int}` |

## Proposed live extension 2.1

| Record | Contract and validation |
|---|---|
| RequestContext | owner_scope, session_id, allowed_lesson_ids, language, request_id from authorised caller |
| Lesson | Existing metadata plus revision, graph_revision, capabilities, warnings, coverage; immutable source revision |
| Focus | lesson_id, revision, item_id, location, optional visual_id/cursor_x, selection_epoch; validate against pinned scope; x=0 valid |
| Location | Exactly one PDF page/block/optional normalized upright bbox or video time_ms/optional end_ms |
| Evidence | id, source_revision, location, raw text or crop, extraction method, model version, review state; video modality/timing basis |
| Claim | subject/predicate/object, evidence IDs, qualifiers and proposed/accepted/disputed/rejected state |
| Answer | turn_id, status, answer, spoken_text, uncertain, citations, derivation, optional clarification, revision; only answered is certain |
| AudioSpec | pcm_s16le, mono, 16 kHz, 100 ms frames (3,200 bytes) |
| TurnMemory | session/lesson/revision, resolved entities/operation, last_x, expiration; verified successful semantics only |

These are design-level contracts pending formal models and JSON round-trip validation in Phase 1. The prepared runtime examples remain unchanged. Future evidence and graph fixtures must distinguish actual source coordinates from logical prepared anchors.
