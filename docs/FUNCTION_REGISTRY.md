# Function registry

Baseline audit at `afdf130`. Names in this registry that do not exist in the source are proposed by the design. `IMPLEMENTED` describes existing prepared or local functionality and `NOT_STARTED` describes proposed live work. Replacement-provider coverage uses local deterministic data. The commit column identifies the audited baseline for existing code, and will record actual introducing commits when future functions exist.

| Function | Module | Phase | Status | Input → output | Dependencies | Tests / planned test | Commit | Live verification |
|---|---|---|---|---|---|---|---|---|
| `Pipeline.__init__` | `pipeline` | 1 | IMPLEMENTED | provider, callback → instance | get_provider | test_swap, test_video | afdf130 | pending live |
| `Pipeline.pdf` | `pipeline` | 1/5 | IMPLEMENTED | path or bytes → lesson | extract_pdf, run | test_pdf, test_invalid | afdf130 | native PDF only |
| `Pipeline.youtube` | `pipeline` | 1/6 | IMPLEMENTED | URL → lesson | video_id, run | test_video, test_invalid | afdf130 | prepared only |
| `Pipeline._resolve` | `pipeline` | 1/2 | IMPLEMENTED | lesson, item ID → item and location | items | test_video, test_pdf | afdf130 | prepared only |
| `Pipeline.ask` | `pipeline` | 3/7 | IMPLEMENTED | lesson, ID, text → answer dict | _resolve, tutor | test_video | afdf130 | prepared only |
| `Pipeline.practice` | `pipeline` | 7 | IMPLEMENTED | lesson, ID → prompt/key or None | _resolve, practice | test_pdf, test_video | afdf130 | prepared only |
| `video_id` | `pipeline.sources` | 6 | IMPLEMENTED | HTTPS URL → ID | urllib, regex | test_video, test_invalid | afdf130 | deterministic |
| `extract_pdf` | `pipeline.sources` | 5 | IMPLEMENTED | PDF bytes → page text dicts | PDFium | test_pdf, test_invalid | afdf130 | local baseline |
| `fixture` | `pipeline.providers` | 1 | IMPLEMENTED | fixture name → dict | JSON, Path | test_contracts | afdf130 | prepared only |
| `Prepared.observe` | `pipeline.providers` | 6 | IMPLEMENTED | video ID → observations | DEMO_ID | test_video, test_unknown_sources | afdf130 | prepared only |
| `Prepared.describe` | `pipeline.providers` | 6 | IMPLEMENTED | observation → decision | fixture | test_contracts | afdf130 | prepared only |
| `Prepared.inspect_page` | `pipeline.providers` | 5 | IMPLEMENTED | bytes, page → blocks | fixture, sample PDF | test_unknown_sources | afdf130 | prepared only |
| `Prepared.tutor` | `pipeline.providers` | 3 | IMPLEMENTED | lesson, item, question → str or None | fixed templates | test_video | afdf130 | prepared only |
| `Prepared.practice` | `pipeline.providers` | 7 | IMPLEMENTED | lesson, item → pair or None | fixed template | test_pdf | afdf130 | prepared only |
| `get_provider` | `pipeline.providers` | 1 | IMPLEMENTED | none → Prepared | Prepared | test_contracts | afdf130 | prepared only |
| `attach` | `pipeline.worker` | 1/2 | IMPLEMENTED | record/map/location → modified record/map | provider | test_contracts; conflict case needed | afdf130 | deterministic |
| `timeline` | `pipeline.worker` | 6 | IMPLEMENTED | ID/provider/stage → payload | observe, describe, attach | test_swap, test_contracts | afdf130 | prepared only |
| `document` | `pipeline.worker` | 5 | IMPLEMENTED | bytes/provider/stage → payload | extract_pdf, attach | test_contracts | afdf130 | native text only |
| `items` | `pipeline.worker` | 1 | IMPLEMENTED | lesson → records | source_type | test_contracts | afdf130 | deterministic |
| `run` | `pipeline.worker` | 1/2 | IMPLEMENTED | ID/source/provider/stage → lesson | document, timeline, items | test_contracts, test_video | afdf130 | prepared only |
| `main` | `pipeline.__main__` | 9 | IMPLEMENTED | CLI args → JSON/exit | argparse, Pipeline | manual smoke; CLI tests needed | afdf130 | prepared only |
| `Pipeline.live` | `pipeline` | 1 | NOT_STARTED | config/context/ports → Pipeline | typed records and ports | missing required port, mode isolation | — | pending |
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

The phase 1 typed configuration, validators, error taxonomy, progress and serialization helpers will receive concrete function names during implementation, as will phase 8 evaluation tooling. No application-level browser functions are included in the AI implementation registry.
