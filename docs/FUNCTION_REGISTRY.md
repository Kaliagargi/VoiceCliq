# Function registry

Phase 1 registry updated after local implementation. `IMPLEMENTED` describes working deterministic or local functions, `MOCK_TESTED` identifies interfaces exercised with local test adapters, and `NOT_STARTED` describes future implementation. The commit column identifies the latest relevant local change or the audited baseline. No external AI provider has been verified.

| Function | Module | Phase | Status | Input → output | Dependencies | Tests / planned test | Commit | Live verification |
|---|---|---|---|---|---|---|---|---|
| `Pipeline.__init__` | `pipeline` | 1 | IMPLEMENTED | provider, callback → instance | get_provider | test_swap, test_video, test_construction_is_explicit | d2608a1 | pending live |
| `Pipeline.pdf` | `pipeline` | 1/5 | MOCK_TESTED | path or bytes → lesson | extract_pdf, run | test_pdf, test_invalid, test_pdf_input, test_pipeline_live | 9295a81 | mock live; deterministic prepared |
| `Pipeline.youtube` | `pipeline` | 1/6 | MOCK_TESTED | URL → lesson | video_id, run | test_video_id, test_pipeline_live | a159a86 | mock live; deterministic prepared |
| `Pipeline._resolve` | `pipeline` | 1/2 | IMPLEMENTED | lesson, item ID → item and location | items | test_selection, test_video, test_pdf | 7b81bac | prepared only |
| `Pipeline.ask` | `pipeline` | 3/7 | IMPLEMENTED | lesson, ID, text → answer dict | _resolve, tutor | test_ask, test_video, test_pipeline_live | 0adf2bb | prepared only |
| `Pipeline.practice` | `pipeline` | 7 | IMPLEMENTED | lesson, ID → prompt/key or None | _resolve, practice | test_practice, test_pdf, test_video | 42abe76 | prepared only |
| `video_id` | `pipeline.sources` | 6 | IMPLEMENTED | HTTPS URL → ID | urllib, regex | test_video_id | 295709f | deterministic |
| `extract_pdf` | `pipeline.sources` | 5 | IMPLEMENTED | PDF bytes → page text dicts | PDFium | test_pdf_input, test_pdf, test_invalid | 9295a81 | local baseline |
| `fixture` | `pipeline.providers` | 1 | IMPLEMENTED | fixture name → dict | JSON, Path | test_contracts | afdf130 | prepared only |
| `Prepared.observe` | `pipeline.providers` | 6 | IMPLEMENTED | video ID → observations | DEMO_ID | test_video, test_unknown_sources | afdf130 | prepared only |
| `Prepared.describe` | `pipeline.providers` | 6 | IMPLEMENTED | observation → decision | fixture | test_contracts | afdf130 | prepared only |
| `Prepared.inspect_page` | `pipeline.providers` | 5 | IMPLEMENTED | bytes, page → blocks | fixture, sample PDF | test_unknown_sources | afdf130 | prepared only |
| `Prepared.tutor` | `pipeline.providers` | 3 | IMPLEMENTED | lesson, item, question → str or None | fixed templates | test_video | afdf130 | prepared only |
| `Prepared.practice` | `pipeline.providers` | 7 | IMPLEMENTED | lesson, item → pair or None | fixed template | test_pdf | afdf130 | prepared only |
| `get_provider` | `pipeline.providers` | 1 | IMPLEMENTED | none → Prepared | Prepared | test_contracts | afdf130 | prepared only |
| `attach` | `pipeline.worker` | 1/2 | IMPLEMENTED | record/map/location → modified record/map | provider | test_attach, test_contracts | 2a2f0ac | deterministic |
| `timeline` | `pipeline.worker` | 6 | IMPLEMENTED | ID/provider/stage → payload | observe, describe, attach | test_timeline, test_swap, test_contracts | 150ffb9 | prepared only |
| `document` | `pipeline.worker` | 5 | IMPLEMENTED | bytes/provider/stage → payload | extract_pdf, attach | test_document, test_pdf_input, test_contracts | 9295a81 | native text only |
| `items` | `pipeline.worker` | 1 | IMPLEMENTED | lesson → records | source_type | test_contracts | afdf130 | deterministic |
| `run` | `pipeline.worker` | 1/2 | IMPLEMENTED | ID/source/provider/stage → lesson | document, timeline, items | test_output_validation, test_contracts | ec53612 | prepared only |
| `main` | `pipeline.__main__` | 9 | IMPLEMENTED | CLI args → JSON/exit | argparse, Pipeline | manual smoke; CLI tests needed | afdf130 | prepared only |
| `Pipeline.live` | `pipeline` | 1 | MOCK_TESTED | config/context/ports → Pipeline | typed records and ports | test_pipeline_live, test_ports | a159a86 | mock live; real pending |
| `get_evidence` | `pipeline` | 2 | NOT_STARTED | revision and IDs → authorised evidence | GraphStore, RequestContext | cross-owner/revision denial | — | pending |
| `begin_revision` | `pipeline.graph.store` | 2 | NOT_STARTED | context/digest/config → build | SQLite revision keys | reuse complete builds, failed rebuild | — | pending |
| `mint_node` | `pipeline.graph.build` | 2 | NOT_STARTED | scope/kind/anchor/attributes → node | node schema | deterministic IDs, scoped aliases | — | pending |
| `add_claim` | `pipeline.graph.build` | 2 | NOT_STARTED | subject/predicate/object/evidence → claim | graph schema, evidence | invalid pair, missing evidence | — | pending |
| `validate_graph` | `pipeline.graph.build` | 2 | NOT_STARTED | build → validation report | typed claims, evidence | dangling refs, disputed signs and conditions | — | pending |
| `index_chunks` | `pipeline.graph.search` | 2 | NOT_STARTED | build/blocks → index | graph, SQLite | headers/rows and qualifier coverage | — | pending |
| `publish_revision` | `pipeline.graph.store` | 2 | NOT_STARTED | build/report → graph ref | transaction, validation | rollback, concurrent publication | — | pending |
| `anchor_candidates` | `pipeline.graph.search` | 2 | NOT_STARTED | focus/mention → ranked nodes | scoped aliases | ties, swapped styles | — | pending |
| `traverse` | `pipeline.graph.search` | 2 | NOT_STARTED | ref/seeds/edge types/limits → subgraph | graph | cycle, bounds, qualifiers | — | pending |
| `retrieve` | `pipeline.graph.search` | 2/7 | NOT_STARTED | ref/query/focus/constraints → evidence | index, traversal | disputed evidence and owner isolation | — | pending |
| `delete_revision` | `pipeline.graph.store` | 2 | NOT_STARTED | context/ref → receipt | storage, indexes | revocation and scoped deletion | — | pending |
| `ask_detailed` | `pipeline` | 3 | NOT_STARTED | focus/text/session/turn → Answer | reasoning, evidence, memory | idempotent turns, two citations | — | pending |
| `parse_intent` | `pipeline.reasoning.intent` | 3 | NOT_STARTED | text/glossary/memory → candidates | intent port/schema | malformed JSON, unsupported request | — | pending |
| `resolve_entities` | `pipeline.reasoning.intent` | 3 | NOT_STARTED | intent/focus/graph → bound intent | anchors | x=0, swapped labels, ambiguity | — | pending |
| `resolve_followup` | `pipeline.reasoning.intent` | 3 | NOT_STARTED | partial intent/memory → complete intent | revision-scoped memory | expiry, source switch | — | pending |
| `fetch_support` | `pipeline.reasoning.grounding` | 3 | NOT_STARTED | bound entities/ref → evidence bundle | retrieve | missing operand, disputed claim | — | pending |
| `compile_plan` | `pipeline.reasoning.plans` | 3 | NOT_STARTED | bound intent/support → steps | operation allowlist | injected code, unsupported op | — | pending |
| `validate_plan` | `pipeline.reasoning.plans` | 3 | NOT_STARTED | plan/support → checked plan/error | typed steps, units/domain | invalid references, budget | — | pending |
| `evaluate_quadratic` | `pipeline.reasoning.rules` | 3 | NOT_STARTED | a,h,k,x → value and trace | checked arithmetic | unseen coefficients, zero, negative | — | pending |
| `compare_values` | `pipeline.reasoning.rules` | 3 | NOT_STARTED | lhs/rhs/unit → signed relation | typed quantities | reverse/equal values, mismatch | — | pending |
| `follow_relation` | `pipeline.reasoning.rules` | 3 | NOT_STARTED | node/predicate/direction → neighbours | graph traversal | directional edges and ambiguity | — | pending |
| `explain_claims` | `pipeline.reasoning.grounding` | 3 | NOT_STARTED | evidence/question → explanation | verified evidence | exceptions, no unsupported causes | — | pending |
| `verify_answer` | `pipeline.reasoning.grounding` | 3 | NOT_STARTED | draft/trace/bundle → verified answer | recomputation, citations | wrong number, missing source | — | pending |
| `choose_clarification` | `pipeline.reasoning.intent` | 3 | NOT_STARTED | unresolved detail → question | candidate bindings | preserve resolved slots | — | pending |
| `commit_turn` | `pipeline.reasoning` | 3 | NOT_STARTED | session/answer/plan → memory | verified answer, expiry | failure/cancel does not overwrite | — | pending |
| `open_turn` | `pipeline` | 4 | NOT_STARTED | focus/audio spec/session → turn handle | voice session | duplicate start, stale focus | — | pending |
| `push_audio` | `pipeline` | 4 | NOT_STARTED | ID/sequence/PCM → event(s) | frame validation, ASR | duplicate/missing frames | — | pending |
| `finish_turn` | `pipeline` | 4 | NOT_STARTED | turn ID → terminal event | ASR, ask_detailed | repeated finish, no speech | — | pending |
| `cancel_turn` | `pipeline` | 4 | NOT_STARTED | turn ID/reason → cancelled event | epoch, cleanup | delayed response, mid-finalization | — | pending |
| `create_session` | `pipeline.voice.session` | 4 | NOT_STARTED | context/focus/policy → voice session | Scope and focus | one active turn, timeout | — | pending |
| `validate_frame` | `pipeline.voice.session` | 4 | NOT_STARTED | spec/seq/PCM → chunk or error | AudioSpec | frame lengths, duplicates, missing | — | pending |
| `detect_speech` | `pipeline.voice.session` | 4 | NOT_STARTED | frame/state → speech event | PCM stats/timeouts | silence, long pauses | — | pending |
| `transcribe_stream` | `pipeline.voice.asr` | 4 | NOT_STARTED | frames/locale/glossary → transcript events | ASR port | partial stream, failure, cancellation | — | pending |
| `assemble_final` | `pipeline.voice.asr` | 4 | NOT_STARTED | final events → transcript | event IDs | reorder, duplicate, uncertain alternatives | — | pending |
| `normalise_math_speech` | `pipeline.voice.asr` | 4 | NOT_STARTED | transcript/aliases → tokens | lexicon | minus, decimal and ambiguities | — | pending |
| `render_spoken` | `pipeline.voice.speech` | 4 | NOT_STARTED | answer/preferences → spoken text | grounded answer | units/signs/grouping | — | pending |
| `synthesise` | `pipeline.voice.speech` | 4 | NOT_STARTED | text/voice → audio or fallback | optional TTS port | provider unavailable, cancel | — | pending |
| `read_pdf` | `pipeline.live.pdf` | 5 | NOT_STARTED | source/limits → document ref | PDFium, digest | invalid/encrypted/oversize | — | pending |
| `inspect_page` | `pipeline.live.pdf` | 5 | NOT_STARTED | document/page number → page metadata | PDFium | rotation, page bounds, render cap | — | pending |
| `extract_spans` | `pipeline.live.pdf` | 5 | NOT_STARTED | page → spans | text geometry | minus, superscripts, multiple columns | — | pending |
| `render_region` | `pipeline.live.pdf` | 5 | NOT_STARTED | box/scale → crop | raster budget | upright coordinate transforms | — | pending |
| `detect_regions` | `pipeline.live.pdf` | 5 | NOT_STARTED | spans/image → regions | geometry, image | headings, table, fallback | — | pending |
| `route_ocr` | `pipeline.live.pdf` | 5 | NOT_STARTED | region/spans → route | overlapping geometry | scanned, native, mixed | — | pending |
| `ocr_region` | `pipeline.live.pdf` | 5 | NOT_STARTED | crop/language → spans/warnings | OCR port | missing confidence, transforms | — | pending |
| `merge_spans` | `pipeline.live.pdf` | 5 | NOT_STARTED | native/OCR spans → reconciled spans | geometry | duplicate text, conflicting exponent | — | pending |
| `order_blocks` | `pipeline.live.pdf` | 5 | NOT_STARTED | regions/spans → blocks | reading order | multi-column, continuation | — | pending |
| `extract_table` | `pipeline.live.pdf` | 5 | NOT_STARTED | table block/crop → cells | layout/OCR | headers, unit, blank vs zero | — | pending |
| `parse_equation` | `pipeline.live.pdf` | 5 | NOT_STARTED | expression/geometry/crop → candidate | restricted grammar | grouping/unary minus, unsupported | — | pending |
| `inspect_figure` | `pipeline.live.pdf` | 5 | NOT_STARTED | crop/caption/context → candidate | vision port | labels, arrow direction, unknown axis | — | pending |
| `link_mentions` | `pipeline.live.pdf` | 5 | NOT_STARTED | blocks/candidates → relations | scoped graph types | repeated symbols, captions across pages | — | pending |
| `reconcile_claims` | `pipeline.live.pdf` | 5 | NOT_STARTED | candidates/evidence → accepted/disputed claims | independent checks | sign/legend conflict | — | pending |
| `describe_block` | `pipeline.live.pdf` | 5 | NOT_STARTED | block/claims/verbosity → description | evidence, narration | missing labels, mathematical grouping | — | pending |
| `assemble_document` | `pipeline.live.pdf` | 5 | NOT_STARTED | pages/graph → Lesson | publication and schema | page retry and missing warnings | — | pending |
| `resolve_video` | `pipeline.live.video` | 6 | NOT_STARTED | ID/policy → video ref or error | metadata/provider | unavailable/long/disallowed video | — | pending |
| `plan_windows` | `pipeline.live.video` | 6 | NOT_STARTED | duration/budget → windows | limits, capabilities | overlap and clipping support | — | pending |
| `observe_window` | `pipeline.live.video` | 6 | NOT_STARTED | ref/window → observations | video port | malformed output, uncertain timestamps | — | pending |
| `align_observations` | `pipeline.live.video` | 6 | NOT_STARTED | intervals → ordered observations | timing provenance | bounds, relative time, duplicate overlap | — | pending |
| `classify_gap` | `pipeline.live.video` | 6 | NOT_STARTED | observation/speech → decision | evidence comparison | already explained, uncertainty | — | pending |
| `schedule_description` | `pipeline.live.video` | 6 | NOT_STARTED | decision/pauses/rate → cue or skip | verified timing | no verified silence, insufficient gap | — | pending |
| `build_timeline` | `pipeline.live.video` | 6 | NOT_STARTED | observations/cues → lesson | temporal graph | supersedes, no future evidence | — | pending |
| `select_concept` | learning module TBD | 7 | NOT_STARTED | focus/choice → concept ID | retrieve | user preference, ambiguous focus | — | pending |
| `create_practice` | learning module TBD | 7 | NOT_STARTED | concept/evidence/seed → prompt and rubric | checked reasoner | unseen variation, private key | — | pending |
| `grade_attempt` | learning module TBD | 7 | NOT_STARTED | item/version/response → result | rubric, math normalisation | equivalent value, uncertain transcript | — | pending |
| `explain_feedback` | learning module TBD | 7 | NOT_STARTED | result/evidence → correction | validation, evidence | uncertainty vs incorrect response | — | pending |

Additional Phase 1 functions are catalogued below. Phase 8 evaluation tooling will receive concrete names during implementation. No application-level browser functions are included in the AI engineering registry.

| Function | Module | Phase | Status | Input → output | Dependencies | Tests | Commit | Live verification |
|---|---|---|---|---|---|---|---|---|
| `PipelineConfig.__post_init__` | config | 1 | IMPLEMENTED | configuration fields → valid config | stdlib/errors | test_config | 49e9706 | deterministic |
| `PipelineConfig.from_env` | config | 1 | IMPLEMENTED | environment mapping → config | os | test_config | 49e9706 | deterministic |
| `require_text` | contracts | 1 | IMPLEMENTED | value/name → validation | errors | test_contracts | a1856de | deterministic |
| `require_integer` | contracts | 1 | IMPLEMENTED | value/name/minimum → validation | errors | test_contracts | a1856de | deterministic |
| `require_number` | contracts | 1 | IMPLEMENTED | numeric value/name → validation | math | test_contracts | a1856de | deterministic |
| `require_text_tuple` | contracts | 1 | IMPLEMENTED | tuple/name/uniqueness → validation | require_text | test_contracts | a1856de | deterministic |
| `record_dict` | contracts | 1 | IMPLEMENTED | typed instance → JSON-ready dict | dataclasses/json | test_contracts | a1856de | deterministic |
| `PdfLocation.__post_init__` | contracts | 1 | IMPLEMENTED | page/block/bbox → validated location | numeric validation | test_contracts | a1856de | deterministic |
| `VideoLocation.__post_init__` | contracts | 1 | IMPLEMENTED | time/end → validated location | numeric validation | test_contracts | a1856de | deterministic |
| `RequestContext.__post_init__` | contracts | 1 | IMPLEMENTED | owner/session/allowed IDs/language/request → context | text validation | test_contracts | a1856de | deterministic |
| `RequestContext.require_lesson` | contracts | 1 | IMPLEMENTED | lesson ID/owner → access check | context allowlist | test_contracts | a1856de | deterministic |
| `Focus.__post_init__` | contracts | 1 | IMPLEMENTED | lesson/revision/item/location/epoch/x → focus | Location | test_contracts | a1856de | deterministic |
| `Evidence.__post_init__` | contracts | 1 | IMPLEMENTED | source region/method/version/state/content → evidence | Location | test_contracts | a1856de | shape tested |
| `Claim.__post_init__` | contracts | 1 | IMPLEMENTED | typed relation/evidence/state → claim | primitive validators | test_contracts | a1856de | shape tested |
| `EvidenceLink.__post_init__` | contracts | 1 | IMPLEMENTED | evidence ID/location/revision → link | Location | test_contracts | a1856de | shape tested |
| `Answer.__post_init__` | contracts | 1 | IMPLEMENTED | status/text/citations/trace → answer shape | EvidenceLink | test_contracts | a1856de | shape tested |
| `AudioSpec.__post_init__` | contracts | 1 | IMPLEMENTED | encoding/rate/channels/frame → spec | integer validation | test_contracts | a1856de | deterministic |
| `AudioSpec.frame_bytes` | contracts | 1 | IMPLEMENTED | valid spec → byte count | PCM config | test_contracts | a1856de | deterministic |
| `TurnMemory.__post_init__` | contracts | 1 | IMPLEMENTED | scoped semantics/expiry → memory shape | primitive validators | test_contracts | a1856de | shape tested |
| `QuadraticCoefficients.__post_init__` | contracts | 1 | IMPLEMENTED | a,h,k → valid parameters | require_number | test_lesson_contracts | 5e5828a | deterministic |
| `Visual.__post_init__` | contracts | 1 | IMPLEMENTED | ID/kind/state/evidence/curve params → visual | validators, coefficients | test_lesson_contracts | 5e5828a | shape tested |
| `PdfBlock.__post_init__` | contracts | 1 | IMPLEMENTED | text/description/ID/links → block | validators | test_lesson_contracts | 5e5828a | shape tested |
| `PdfPage.__post_init__` | contracts | 1 | IMPLEMENTED | physical page and blocks → page | PdfBlock | test_lesson_contracts | 5e5828a | shape tested |
| `VideoMoment.__post_init__` | contracts | 1 | IMPLEMENTED | observation time/description/evidence → moment | VideoLocation | test_lesson_contracts | 5e5828a | shape tested |
| `SkippedObservation.__post_init__` | contracts | 1 | IMPLEMENTED | ID and reason → skipped item | require_text | test_lesson_contracts | 5e5828a | shape tested |
| `Lesson.__post_init__` | contracts | 1 | IMPLEMENTED | scoped metadata and pages/timeline → validated manifest | source records | test_lesson_contracts | c830d1e | shape tested |
| `Lesson.to_dict` | contracts | 1 | IMPLEMENTED | manifest → schema 2.1 dictionary | record_dict | test_lesson_contracts | c830d1e | deterministic |
| `SourceRequest.__post_init__` | ports | 1 | IMPLEMENTED | ID/context/config → checked request | RequestContext/Config | test_ports | c70a5bf | deterministic |
| `LivePorts.__post_init__` | ports | 1 | MOCK_TESTED | required/optional adapters → registry | callable interfaces | test_ports | c70a5bf | real pending |
| `PdfAnalysisPort.analyze_pdf` | ports | 5 | MOCK_TESTED | bounded PDF bytes/request/progress → Lesson | injected adapter | test_live_worker, test_pipeline_live | c70a5bf | concrete pending |
| `VideoAnalysisPort.analyze_video` | ports | 6 | MOCK_TESTED | canonical ID/request/progress → Lesson | injected adapter | test_live_worker, test_pipeline_live | c70a5bf | concrete pending |
| `VisualAnalysisPort.inspect_visual` | ports | 5 | NOT_STARTED | crop/context/config → evidence | injected vision port | interface declared, actual provider pending | c70a5bf | pending |
| `RetrievalPort.retrieve` | ports | 2 | NOT_STARTED | focus/query/context → evidence | injected retrieval port | test_ports wiring only | c70a5bf | pending |
| `IntentPort.parse_intent` | ports | 3 | NOT_STARTED | text/glossary/memory/context/config → candidates | injected intent port | interface declared, actual provider pending | c70a5bf | pending |
| `SpeechRecognitionPort.transcribe_stream` | ports | 4 | NOT_STARTED | PCM frames/spec/glossary/context/config → events | injected ASR | interface declared, actual provider pending | c70a5bf | pending |
| `SpeechSynthesisPort.synthesise` | ports | 4 | NOT_STARTED | spoken text/voice/context/config → audio | injected TTS | interface declared, actual provider pending | c70a5bf | pending |
| `StageReporter.__init__` | progress | 1 | IMPLEMENTED | callback → reporter | callable validation | test_progress | b4b2e17 | deterministic |
| `StageReporter.__call__` | progress | 1 | IMPLEMENTED | stage → callback and structured log | logging/re | test_progress | b4b2e17 | deterministic |
| `read_pdf_source` | sources | 1 | IMPLEMENTED | path/bytes/limit → bounded PDF bytes | Path/config | test_pdf_input | d3f9de4 | local input |
| `validate_prepared_lesson` | validation | 1 | IMPLEMENTED | schema 2.0 dictionary → structure validation | JSON and primitive validators | test_output_validation | 130ab4c | deterministic |
| `validate_live_lesson` | validation | 1 | MOCK_TESTED | manifest/request/source → scope/limit validation | Lesson/SourceRequest | test_live_validation | cd27c88 | real pending |
| `run_live` | worker | 1 | MOCK_TESTED | canonical source/request/ports/stage → 2.1 lesson dict | live adapters and validation | test_live_worker | e3721c0 | real pending |

See [Phase 1 function catalogue](implementation/phase_01_core_architecture.md#d-function-implementation-catalogue) for individual processing algorithms, examples, error conditions and performance considerations.
