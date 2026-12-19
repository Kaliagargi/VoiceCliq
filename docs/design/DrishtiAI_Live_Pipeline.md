# DrishtiAI | Live AI pipeline and voice interaction

**Engineering design · v1 · proposed branch `feat/live-ai` off `demo/ai-only` at `9f32f13`**  
Gargi owns the Python AI layer. The application teammate owns device access, UI, identity, transport, playback and cloud deployment. This document specifies interfaces and tests for future implementation. The current prepared provider remains the regression baseline.

## 1. First end-to-end target

A student opens the bundled one-page worksheet, focuses the dashed curve and moves to x = 3. They press M, ask “How much higher is this one than the solid one?”, and press M again. The app says “Four units higher. At x equals three, the dashed curve is at two and the solid curve is at negative two.” The student can ask “And at one?” without repeating the comparison. Their reading position stays fixed.

This is the first release gate. It requires speech recognition, explicit focus, graph relationships, arithmetic, two citations, speech output and cancellation. A stored answer to the demonstration question cannot pass the unseen-equation test in section 12.

| Input | What is built once | What happens at question time |
|---|---|---|
| PDF path or bytes | Reading order, text spans, crops, equations, labels, graph and search index | Retrieve a small evidence set around the current block, reason and cite the actual blocks |
| Public YouTube link | Timed observations, speech summaries, descriptions, graph and search index | Resolve selected time and visual version, answer from timed evidence |
| Learner speech or typed text | A short-lived turn tied to a frozen location | Transcribe speech, infer intent, validate a symbolic plan, answer or clarify |

No lecture file uploads. No always-on microphone. Raw speech is separate from the educational graph. The learning material is processed once per source revision. A question never triggers an automatic full re-analysis.

## 2. System boundaries

```mermaid
flowchart TD
  A{"Lesson input"} -->|PDF| B["Text, layout and crops"]
  A -->|YouTube| C["Timed visual and spoken evidence"]
  B --> D["Extract typed claims"]
  C --> D
  D --> E{"Evidence checks"}
  E -->|Pass| F["Versioned graph and search index"]
  E -->|Conflict| G["Review queue and readable fallback"]
  F --> H["Lesson manifest"]
  H --> I["Frozen learner position"]
  J["Voice or text"] --> K["Interpret question"]
  I --> K
  K --> L["Resolve references and retrieve evidence"]
  F --> L
  L --> M{"Validated plan?"}
  M -->|Yes| N["Execute rules and verify citations"]
  M -->|Ambiguous| O["Ask one clarification"]
  M -->|Unsupported| P["Explain missing evidence"]
  N --> Q["Text, speech and source links"]
```

### Implementation map

| File or module | Change | Owner |
|---|---|---|
| pipeline/__init__.py | Keep Pipeline.pdf, youtube, ask and practice. Add open_turn, push_audio, finish_turn, cancel_turn and ask_detailed. | AI |
| pipeline/sources.py | Retain video_id and size checks. Replace page-wide extraction in live mode with span and geometry extraction. | AI |
| pipeline/worker.py | Preserve run as dispatcher. Isolate document and timeline. Validate before publishing indexes. | AI |
| pipeline/providers.py | Keep Prepared and the current Provider protocol for old tests. Add separately injectable live ports for speech, visual analysis, retrieval, intent and synthesis. | AI |
| pipeline/live/pdf.py and video.py | Implement the source-specific functions below. | AI |
| pipeline/graph/{schema,build,store,search}.py | Typed claims, evidence, versioning, traversals, lexical search and optional embeddings. | AI |
| pipeline/reasoning/{intent,plans,rules,grounding}.py | Constrained semantic parsing, deterministic checks and answer provenance. | AI |
| pipeline/voice/{session,asr,speech}.py | Audio validation, turn lifecycle, transcription and speech-ready output. | AI |
| pipeline/contracts.py and tests/ | Typed records, serializers, compatibility fixtures and provider-independent tests. | AI |
| Application boundary | Focus and key handling, permission prompt, capture, audio conversion, playback, screen-reader announcements, session authentication and deletion UI. | Teammate |

**Compatibility.** Existing tutor returns a string and Pipeline.ask attaches the selected item's location. Keep that code path for Prepared. Live ask calls ask_detailed and projects answer, uncertain and citations without replacing its evidence. The existing _resolve anchors focus only. Existing attach uses setdefault on a visual ID. Reject conflicting repeated IDs and keep all source mentions before deduplicating. A model cannot set its own approval flag.

## 3. Public Python contract

All signatures below are proposed unless marked existing. Synchronous calls return Python records serialisable to JSON. Streaming methods are async. Doc and video processing emit progress through the existing callback. RequestContext is supplied by the authenticated caller or a local session factory. It must never be inferred from the question.

| Function | Inputs | Output and behaviour |
|---|---|---|
| Pipeline.pdf(source) · existing | Path, str or bytes | Lesson with ordered pages and blocks. Live adds immutable revision and evidence references. |
| Pipeline.youtube(url) · existing | HTTPS YouTube URL | Lesson with video_id, moments, skipped reasons and timing provenance. |
| Pipeline.ask(lesson, item_id, question) · existing | Lesson, valid item, text | Compatible dictionary containing answer, uncertain and citations. No microphone required. |
| Pipeline.practice(lesson, item_id) · existing | Selected item | Internal prompt, answer_key and citation or None. Keep the key private. |
| Pipeline.live(config, context, ports) | Model IDs, quotas, authorised scope and concrete dependencies | Configured Pipeline. Fail explicitly on missing required ports. Never silently switch to fixtures. |
| ask_detailed(focus, text, session_id, turn_id) | Frozen Focus, final question, session and unique request | Answer with status, spoken text, evidence links, calculations and optional clarification. Repeated turn IDs return the same result. |
| open_turn(focus, audio_spec, session_id) | Frozen Focus and agreed audio format | TurnHandle with turn_id, deadline and accepted format. No device access inside Python. |
| push_audio(turn_id, sequence, pcm) | Consecutive numbered raw frames | Partial transcript events for display, or no event. Never execute interim text. |
| finish_turn(turn_id) | End of stream, exactly once | Final transcript followed by ask_detailed result. A repeat returns the cached terminal event. |
| cancel_turn(turn_id, reason) | Escape, source change, permission loss or timeout | Cancelled event, invalidated callbacks and released buffers. No new inference on cancelled turns. |
| get_evidence(lesson_id, revision, evidence_ids) | Authorised immutable references | Page and region or video interval, excerpt and review state. No unrestricted file paths. |

### Records shared across functions

| Record | Required fields and invariants |
|---|---|
| RequestContext | owner_scope, session_id, allowed_lesson_ids, language, request_id. Verify access at every read. |
| Lesson | schema_version, lesson_id, analysis_version, mode, source_type, language, visuals and either pages or moments. Live adds revision, graph_revision, capabilities, warnings and coverage. Preserve demo schema 2.0. Version the live extension as 2.1. |
| Focus | lesson_id, revision, item_id, location, optional visual_id, optional cursor_x, selection_epoch. Item must exist in the pinned revision. Zero is a valid x value. |
| Location | Exactly one of {page, block_id, bbox?} or {time_ms, end_ms?}. Physical pages start at 1. Times are integer milliseconds from video start. |
| Evidence | id, location, source_revision, raw_text or crop_ref, extraction_method, model_version, review_state. For video store timing_basis and whether evidence was spoken, visible or derived. |
| Claim | id, subject, predicate, object or typed literal, evidence_ids, status, qualifiers. Use status proposed, accepted, disputed or rejected. |
| Answer | turn_id, status, answer, spoken_text, uncertain, citations[], derivation[], clarification?, revision. Status is answered, clarify, insufficient, cancelled or failed. Only answered has uncertain=false. |
| AudioSpec | encoding=pcm_s16le, channels=1, sample_rate_hz=16000, frame_ms=100. One full frame is 3,200 bytes. No WAV headers. |
| TurnMemory | session_id, lesson_id, revision, previous_resolved_entities, previous_operation, last_x, expires_at. Save successful semantics only. Do not permanently add learner questions to source facts. |

## 4. PDF functions in execution order

The first implementation should retain pypdfium2 for local extraction. Use an OCR adapter for image regions, a vision-capable Bedrock model for structured interpretation and deterministic code for geometry and validation. Start with English worksheets containing graphs, formulas and tables. Use manual review for relationships that cannot be established reliably.

| Function | Input → output | What the function does |
|---|---|---|
| read_pdf(source, limits) | Path or bytes → DocumentRef | Bound reads, check PDF signature, parseability, encryption and page count. Keep the demo caps of 20 MiB and 20 pages initially. Record source digest. |
| inspect_page(doc, page_no) | DocumentRef, 1-based page → PageMeta | Resolve page rotation, width, height, native character count, image coverage and render budget. Map to zero-based library index internally. |
| extract_spans(doc, page) | PageMeta → Span[] | Collect glyph text and boxes, line baseline, font size where available and source offsets. Keep original minus signs and superscript positions. |
| render_region(page, box, scale) | Upright normalised rectangle → CropRef | Rasterise at bounded resolution. Store the transform between crop pixels and full page coordinates. Include vector plots. |
| detect_regions(spans, page_image) | Geometry and page pixels → Region[] | Identify headings, paragraphs, columns, equations, figures, tables, captions and footnotes. Keep whole-page fallback for uncertain layouts. |
| route_ocr(region, spans) | Region and overlap → native, OCR or mixed | Flag blank text layers, garbled characters, missing labels or substantial image areas. A page with native text can still need diagram OCR. |
| ocr_region(crop, language) | CropRef → Span[] and warnings | Use Textract or an interchangeable OCR adapter. Transform boxes back into page space. Preserve confidence and missing tokens. |
| merge_spans(native, ocr) | Two span lists → reconciled spans and conflicts | Suppress repeated words only when text and position agree. Preserve competing signs or exponents for review. |
| order_blocks(regions, spans) | Regions and spans → Block[] | Order columns, retain headings, connect captions by proximity plus explicit references. Keep page continuation and a stable block ID. |
| extract_table(block, crop) | Table region → Table with cells | Preserve row and column labels, merged cells, units, footnotes and blank versus zero. Make each value traceable to the cell box. |
| parse_equation(raw, geometry, crop) | Original expression → EquationCandidate | Recover grouping, superscripts and unary minus. Produce a restricted syntax tree plus spoken form. Preserve raw and normalised versions. |
| inspect_figure(crop, caption, nearby_blocks) | Visual region → FigureCandidate | Return axes, units, legend, labels, styles, directed arrows, curve IDs and evidence boxes. Never fill unreadable labels from subject knowledge. |
| link_mentions(blocks, candidates) | Ordered page objects → proposed relations | Resolve “the dashed line”, “see Fig. 2”, repeated symbols, table notes and the next page's continuation. Scope symbols by example and section. |
| reconcile_claims(candidates, evidence) | Candidate relations → accepted and disputed claims | Check sign, units, axis identity, legend binding and whether independent evidence disagrees. Quarantine a disputed relation while retaining readable text. |
| describe_block(block, claims, verbosity) | Validated claims → short and detailed descriptions | Lead with the important relation. For equations, give grouping. For charts, include axis and units before trends. Mark unavailable details. |
| assemble_document(pages, graph_ref) | Validated pages → Lesson | Publish navigable blocks, visual references, missing-page warnings and coverage. A failed page is announced and retryable. |

**Coordinate convention.** All boxes are [left, top, right, bottom] relative to the upright page, top-left origin and range 0–1. For a 1000 × 2000 pixel render, [100,500,900,1400] becomes [0.1,0.25,0.9,0.7]. Store the rotation transform. Never cite a guessed bounding box.

## 5. YouTube functions

| Function | Input → output | Processing rule |
|---|---|---|
| video_id(url) · existing | Supported YouTube link → canonical ID | Retain exact host checks. Treat a start parameter as a playback preference. A syntactically valid ID does not prove availability. |
| resolve_video(id, policy) | ID and allowed duration → VideoRef or typed error | Check provider support, availability, permitted use and playback status. Use the canonical public URL. |
| plan_windows(video, budget) | Duration and cost cap → Window[] | Start with a short reviewed segment. Overlap boundaries for context. Check whether the provider actually supports clipping before estimating cost. |
| observe_window(ref, window) | URL and time slice → Observation[] | Gemini video adapter separates spoken summary, visible labels, changes, time estimates and uncertainty. Never claim frame precision from approximate model timestamps. |
| align_observations(windows) | Candidate intervals → ordered observations | Convert to absolute milliseconds exactly once, bound to duration and merge overlap duplicates while retaining evolving states. |
| classify_gap(obs, speech_context) | Visible and spoken claims → decision | Already explained, partial, essential, irrelevant or unclear. Keep the reason. A transcript alone cannot establish visual content. |
| schedule_description(decision, pauses, rate) | Missing facts and verified timing → cue or skip | Default to on-demand or pause. Allow automatic narration only inside independently verified silence with a safety margin. |
| build_timeline(observations, cues) | Timed evidence → Lesson | Store each change as a new visual state linked by supersedes. An earlier question must not cite a future drawing. |

Reuse graph and question functions for both sources. A PDF and video are independent until the user explicitly pairs them. A shared equation is a candidate match, never permission to access another lesson.

## 6. Knowledge graph that preserves PDF details

Use a property graph model with a SQLite implementation for the first local build. Keep a GraphStore interface so another store can replace it. Page crops live in private object storage or a scoped local directory. A graph edge points to its evidence. Full text search and optional embeddings propose candidates. Only validated evidence supports the answer.

```mermaid
flowchart TD
  D["Worksheet revision"] -->|contains| P["Page 1"]
  P -->|contains| V["Comparison figure"]
  V -->|series| F["Solid curve f"]
  V -->|series| G["Dashed curve g"]
  F -->|defined by| A["Equation f"]
  G -->|defined by| B["Equation g"]
  A -->|derived vertex| C["Point 2, negative 3"]
  B -->|derived vertex| C
  A -->|supported by| E1["Equation span f"]
  B -->|supported by| E2["Equation span g"]
  V -->|supported by| E3["Plot and style evidence"]
```

### Storage contract

| Table | Primary key and content |
|---|---|
| revisions | scope, lesson_id, revision. Store digest, pipeline version, language, source type, build status, active pointer and creation time. |
| nodes | revision scope plus node_id. Store type, display name, normalised form, attributes JSON and parent scope. |
| edges | revision scope plus edge_id. Store subject_id, predicate, object_id, qualifiers JSON, status and extraction version. Index incoming and outgoing edges. |
| evidence | revision scope plus evidence_id. Store physical location, crop reference or text offsets, modality, extraction method and review state. |
| claim_evidence | revision scope plus claim_id and evidence_id. Store supports or contradicts. A single claim can have multiple supporting regions. |
| search_chunks | revision scope plus chunk_id. Store searchable text, heading path, block_ids and optional embedding reference with model version. |
| turn_state | owner and session plus turn_id. Store only short-lived focus and resolved intent. Delete on expiry. Keep this separate from lesson evidence. |

“Revision scope” means the composite key (owner_scope, lesson_id, revision). Include it in all foreign keys and joins. Never retrieve globally and filter results after generation.

| PDF nuance | Representation | Why it matters |
|---|---|---|
| Paragraph says “except when x = 0” | Claim with EXCEPT_WHEN condition and exact evidence span | A general explanation must retain the exception. |
| Negative sign or exponent is uncertain | Competing raw spans and a DISPUTED expression | Suppress calculations until resolved. |
| Two examples use f differently | Two Function nodes scoped to different Example IDs | Avoid joining unrelated equations by label. |
| Table column says “mass (kg)” | Cell HAS_COLUMN_HEADER → Header HAS_UNIT → kg | A spoken answer includes the correct unit. |
| Figure has multiple curves | Figure HAS_SERIES → Curve HAS_STYLE → label, plus DEFINED_BY → equation | Resolve “the dotted one” only when the binding is clear. |
| Arrow connects diagram regions | Directed FLOWS_TO edge with source and destination anchors | “What comes next?” uses direction rather than visual proximity. |
| Footnote changes a table value | QUALIFIES edge with scope and source location | Include the note in the answer when it changes meaning. |
| Caption continues on another page | CONTINUES_ON and CAPTION_OF with evidence on each page | Answer may cite both pages. |

### Graph functions

| Function | Input → output | Behaviour |
|---|---|---|
| begin_revision(ctx, digest, config) | Scoped source hash and version tuple → BuildHandle | Reuse only complete matching builds. A failed rebuild leaves the last active revision intact. |
| mint_node(scope, kind, local_anchor, attrs) | Stable anchor → Node | Derive deterministic identity inside the revision. Keep aliases separately. |
| add_claim(build, s, predicate, o, qualifiers, evidence_ids) | Typed nodes and supporting regions → Claim | Enforce allowed node pairs, mandatory evidence and explicit polarity. Never turn a question into an extracted fact. |
| validate_graph(build) | Candidate graph → validation report | Check dangling links, invalid boxes, contradictions, scope leaks, accidental reading-order cycles and missing units. Cycles in a circulation diagram are valid. |
| index_chunks(build, blocks) | Blocks grouped by heading and figure → search index | Index formulas, aliases and text. Do not split a row from its headers or a condition from the claim it restricts. |
| publish_revision(build, report) | Validated content → GraphRef | Atomically activate a consistent graph, index and lesson manifest. Keep unavailable regions explicit. |
| anchor_candidates(focus, mention) | Active item, visual, scoped aliases → ranked node IDs | Prefer exact focus and literal labels. Treat plausible ties as ambiguous. |
| traverse(ref, seeds, allowed_edges, depth, cap) | Approved relation paths → bounded subgraph | Start with depth 2 and 40 nodes. Fetch qualifying conditions and evidence even when truncating. If incomplete, return a warning. |
| retrieve(ref, query, focus, constraints) | Text and graph constraints → EvidenceBundle | Merge exact, lexical and optional semantic matches. Rerank by location and support. Reject disputed claims and record the reason. |
| delete_revision(ctx, ref) | Authorised revision → deletion receipt | Revoke access first. Remove graph, chunks, vectors, crops and references. Retain only policy-permitted operational metadata. |

**Example data.** The supplied companion JSON shows the actual sample block IDs plus proposed graph facts. The demo's PDF text block is p1_text, and the prepared figure records are p1_curve_1 and p1_curve_5. The latter are logical anchors for the same plot. They are not separate physical pages or measured crop boxes.

## 7. Voice control with one key

**Default interaction.** Focus the lesson's Ask control. Press M once to start and once to finish. No holding or modifier is required. Escape cancels. Provide a native button named “Ask by voice” with Enter and Space activation, and a typed question alternative. M works only with focus in the designated voice control. Make it remappable and disableable. The app must not intercept typing, key repeats, input method composition, screen reader commands, or unrelated shortcuts. Avoid registering both a keyboard handler and a synthetic click that fire twice. A focused cross-origin YouTube frame may receive keystrokes itself. Put the Ask control immediately before or after the player in focus order.

The browser may ask the learner for microphone permission on first use. Give a short explanation before sending audio to a speech service. Keep recording off until an explicit action. On successful start, pause narration and lesson audio, then emit a brief ready cue before opening the audio gate. Show a persistent recording state and an accessible status message. On finish, stop capture before playing any feedback. Preserve focus and the source position. Default to manual resume after the answer.

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Requesting: activate
    Requesting --> Listening: permission granted
    Requesting --> Idle: denied or cancelled
    Listening --> Finalising: second press or end of speech
    Listening --> Idle: cancel or device lost
    Finalising --> Reasoning: final transcript
    Finalising --> Idle: no speech
    Reasoning --> Clarifying: ambiguous
    Clarifying --> Requesting: answer by voice
    Clarifying --> Reasoning: typed clarification
    Reasoning --> Speaking: verified answer
    Speaking --> Idle: complete or stop
    Speaking --> Requesting: new question
    Reasoning --> Idle: cancel or stale focus
```

### Application teammate's event contract

| Function | Inputs → outputs | Responsibility |
|---|---|---|
| handle_voice_key(event, settings, state) | Keydown, focus, modifiers, repeat flag → start, finish, cancel or ignore | M toggles the focused control, Escape cancels. Do not hijack typing. |
| freeze_focus(player, reader) | Current visible selection → Focus | Capture source ID, version, moment or block, current curve and x before opening the mic. |
| request_capture(turn_token) | User gesture → stream or permission error | Check secure context and microphone permission. Stop any stream arriving after cancellation. |
| normalise_audio(stream, spec) | Device samples → sequenced PCM frames | Downmix, resample, clip safely and produce real mono PCM. Never relabel compressed bytes as PCM. |
| release_capture(reason) | Stream and timers → stopped event | Stop tracks, detach listeners and clear buffers on stop, Escape, hidden tab, disconnect and source switch. |
| present_turn(event, preferences) | Partial, final or terminal event → speech, text and focus restoration | Do not announce every partial result. Offer replay and editable text. Prevent simultaneous screen reader and synthetic speech where configured. |

### AI voice functions

| Function | Inputs → outputs | Behaviour |
|---|---|---|
| create_session(ctx, focus, policy) | Session identity and validated focus → VoiceSession | Bind unique turn_id and epoch. Allow one active turn per session. |
| validate_frame(spec, seq, bytes) | Format and frame → accepted chunk or explicit transport error | Enforce sequence, even byte length, rate and total duration. Ignore duplicate sequence numbers. Stop on missing chunks instead of inventing audio. |
| detect_speech(frame, state) | PCM → speech_started, continue or end | Optional endpoint detection. Start with 6 s no-speech timeout, 1.5 s trailing silence and 30 s maximum. Offer manual stop mode and test longer pauses with learners. |
| transcribe_stream(frames, locale, glossary) | Learner audio → TranscriptEvent stream | Amazon Transcribe Streaming is the proposed adapter. Build a small glossary from the selected lesson. Keep mathematical alternatives if available. |
| assemble_final(events) | Final segments keyed by result ID → Transcript | Drop superseded partials, preserve word order, alternatives and uncertain spans. No arbitrary confidence cutoff without calibration. |
| normalise_math_speech(transcript, aliases) | Raw utterance → token candidates | Preserve “negative”, “squared”, decimal points and variable names. If “four” versus “for” changes the plan, clarify. |
| render_spoken(answer, preferences) | Grounded answer → plain text for speech | Say signs, grouping, units and labels explicitly. Keep the first answer short. Offer derivation on request. |
| synthesise(text, voice) | Text → optional audio stream or text-only fallback | Default to client speech for the demo. Offer Polly later through an adapter. Never reopen the microphone automatically after TTS. |

**Data budget.** At 16 kHz × 2 bytes × 1 channel, a 30-second raw question contains 960,000 bytes before transport framing. Keep a bounded in-memory buffer. Do not log raw audio, transcripts or question text by default. Stop sending frames immediately when cancelled. Previously transmitted audio cannot be recalled. Document provider retention before enabling cloud speech.

**Turn safety.** Every event carries session_id, turn_id, sequence and selection_epoch. On Escape or source switch, invalidate the token before stopping devices. Drop all late responses. When a learner changes selection mid-answer, stop old speech and offer a fresh question. Never answer a new location with an old recording.

## 8. Neuro-symbolic reasoning

The neural model turns speech and natural language into candidate meanings. The symbolic layer checks identities, conditions, allowed operations and arithmetic against the evidence graph. The language model may simplify a verified result. It cannot invent numeric answers, execute generated code or issue arbitrary database queries.

```mermaid
flowchart TD
  T["Final transcript or typed question"] --> I["Parse candidate intent"]
  I --> R["Resolve entities against focus and graph"]
  R --> A{"One supported meaning?"}
  A -->|No| C["Clarify one missing detail"]
  A -->|Yes| P["Compile restricted plan"]
  P --> V{"Types, scope and conditions valid?"}
  V -->|No| U["Report insufficient evidence"]
  V -->|Yes| O{"Operation"}
  O -->|Compute| M["Evaluate approved expressions"]
  O -->|Follow relation| G["Traverse directed edges"]
  O -->|Explain| E["Collect supported claims"]
  M --> H["Ground every claim and value"]
  G --> H
  E --> H
  H --> Q{"All claims supported?"}
  Q -->|Yes| S["Answer with evidence"]
  Q -->|No| U
```

| Function | Input → output | Key rule |
|---|---|---|
| parse_intent(text, glossary, memory) | Text and bounded context → IntentCandidate[] | Constrained JSON with operation, entity mentions, parameters, requested unit, missing slots and original spans. No direct answer. |
| resolve_entities(intent, focus, graph) | Mentions and current selection → BoundIntent or ambiguity | Bind “this one” to current visual, “other” only if unique. Use cursor_x only if the question leaves x implicit. Explicit spoken x takes priority. |
| resolve_followup(bound, memory) | Partial intent and last resolved plan → CompleteIntent | Carry over operands and operation only inside the same authorised lesson revision and topic. Expire after five minutes by default. |
| fetch_support(bound, ref) | Bound entities → EvidenceBundle | Retrieve formulas, units, curve styles, conditions, raw evidence and contradictions. Include both operands. |
| compile_plan(bound, support) | Validated intent → ordered PlanStep[] | Generate steps from an allowlist. Every argument is a literal, a graph ID, or an earlier result. Never evaluate user or model source code. |
| validate_plan(plan, support) | Plan and evidence → CheckedPlan or reason | Validate operation types, numeric range, unit compatibility, domain, evidence status and budget. Start with 12 operations maximum. |
| evaluate_quadratic(coefficients, x) | Approved a,h,k and x → a(x−h)²+k plus calculation trace | Use bounded decimal or rational arithmetic. Distinguish mathematical domain from plotted range. Do not describe extrapolated values as visible. |
| compare_values(lhs, rhs, unit) | Compatible typed quantities → signed difference and relation | Compute lhs minus rhs in specified order. Say lower for a negative result. If equal, say equal. |
| follow_relation(node, predicate, direction) | Graph node and allowed predicate → labelled neighbours and supporting edges | For ambiguous branches, list supported options. Do not assume left-to-right means direction. |
| explain_claims(bundle, question) | Supported statements and qualifications → proposed explanation | Preserve conditions, units and uncertainty. Avoid outside knowledge in source-only mode. |
| verify_answer(draft, trace, bundle) | Claims, calculations, evidence → GroundedAnswer or rejection | Recompute numeric claims, verify entity and citation IDs, check units and scope. Use a deterministic template if paraphrasing changes a fact. |
| choose_clarification(unresolved) | Missing binding or ambiguous transcript → one short question | Ask “Do you mean f or g?” or “Did you say one or minus one?” Preserve other resolved slots. |
| commit_turn(session, answer, plan) | Verified answer and symbolic bindings → updated memory | Save only after successful verification. A failed or cancelled turn must not overwrite the previous binding. |

### Allowed operations for the first live release

| Intent | Required evidence | Symbolic action |
|---|---|---|
| READ or DESCRIBE | Selected block or timestamp | Read supported text or describe a verified visual |
| VALUE_AT | One equation and x | Evaluate the approved expression |
| COMPARE_AT | Two equations, x and compatible units | Evaluate both then subtract in the requested order |
| EXTREMUM | Verified quadratic and domain | Check sign of a, valid interval and endpoints. For a positive unrestricted quadratic the minimum is (h,k). If a is zero, reject the quadratic rule. |
| TABLE_LOOKUP | Table, row, header and units | Resolve the cell, preserve missing values and apply qualifiers |
| FOLLOW_EDGE | Entity and directed relation | Return next or previous supported nodes |
| EXPLAIN | Evidence-linked claims | Explain without inventing unstated causes |

### Worked trace

| Step | Actual value for the sample |
|---|---|
| Frozen focus | Page 1, p1_curve_5, dashed curve g, x = 3 |
| Final transcript | “How much higher is this one than the solid one?” |
| Candidate interpretation | COMPARE_AT, lhs=this, rhs=solid, x omitted |
| Graph bindings | this → curve_5, solid → curve_1, x → cursor 3 |
| Validated operands | g(x) = 5(x−2)²−3 and f(x) = (x−2)²−3 |
| Execute | g(3) = 2, f(3) = −2, difference = 2 − (−2) = 4 |
| Answer | “The dashed curve is four units higher at x equals three.” |
| Evidence | Page 1, equation text and both curve blocks. The difference is a calculation. |
| Follow-up | “And at one?” changes x only. g(1) = 2 and f(1) = −2. |
| Counterexample | At x = 2 the result is zero. Both curves meet at the vertex. Never infer “always higher”. |

The functions have no access to the answer key during extraction. In evaluation, replace the coefficients and style mapping independently. A system that memorises “dashed means five” should fail.

## 9. Learning feedback

| Function | Input → output | Validation |
|---|---|---|
| select_concept(focus, learner_choice) | Selected node or topic → concept ID | Learner preference outranks inferred difficulty. |
| create_practice(concept, evidence, seed) | Verified claims → prompt and private rubric | Ask a variation such as x = 2. Compute the key using the same checked evaluator. |
| grade_attempt(item_id, version, response) | Stored rubric and typed or transcribed answer → result | Confirm uncertain voice tokens. Accept equivalent numerical forms within rubric tolerance. |
| explain_feedback(result, evidence) | Checked result and source → correction and revisit location | Separate an uncertain transcription from an incorrect answer. |

## 10. Dependency choices and operational boundaries

| Concern | First implementation | Later option or fallback |
|---|---|---|
| Local extraction | Existing pypdfium2 and page crops | Textract adapter for scans, preserving page geometry |
| PDF vision and language | Bedrock model with structured response validation | Skip ambiguous figures and retain readable text |
| Video | Gemini public URL adapter | Return explicit unavailable status if analysis fails |
| Graph and search | SQLite adjacency tables and scoped full-text search | Benchmark graph service or embeddings only if measured retrieval needs justify them |
| Speech | Typed test vectors, then Amazon Transcribe Streaming for learner questions | Editable transcript or typed input. This does not reintroduce lecture uploads. |
| Narration | Return spoken_text | Browser speech or optional Polly |
| Storage | Local private project data directory | Private S3 for artefacts, DynamoDB for job state, protected provider credentials |
| Diagnostics | Stage, elapsed time, count, reason and model version | CloudWatch aggregated metrics without source text or audio |

**Failure policy.** Retry transient provider failures once with backoff and the same request ID. Never retry a cancelled recording. Return partial pages when appropriate. Missing access, unsupported media, invalid schemas, disputed facts and permission denial require a specific explanation. No unlabelled fallback to prepared outputs. Invalidate cached analysis when source, parser, model, prompt, language or rule set changes.

**Timing targets, unmeasured.** Aim for a local recording-state cue within 200 ms after permission is granted and an answer within five seconds after end of speech for an indexed lesson. Report median and p95 separately for ASR finalisation, retrieval, inference, reasoning and first audible output. Exclude cold ingestion from turn latency and report it separately.

## 11. Delivery order for two contributors

| Milestone | Gargi | Application teammate | Exit condition |
|---|---|---|---|
| 1 · Contract | Load companion fixture and define typed records | Build against example Focus and Answer | Both agree on revision, IDs, units and citations |
| 2 · Graph | Persist the sample graph and retrieve both equations | Freeze page, visual and cursor state | Source links survive a reload |
| 3 · Typed reasoning | Implement COMPARE_AT, clarification and follow-up | Display grounded answer and navigation | New values change the answer without model calls |
| 4 · Voice | Stub stream, then live ASR and final-only dispatch | M toggle, Escape, device release and fallback | Permission denial, cancellation and delayed responses pass |
| 5 · Real PDF | Extract native, mixed and scanned examples with review | Expose region status and retry | Unseen document has no sample leakage |
| 6 · YouTube | Create timestamped graph and safe narration hints | Player controls and focus restoration | Cue evidence matches a reviewed segment |
| 7 · Evaluation | Freeze unseen fixtures, costs, latency and failures | Run keyboard and screen-reader sessions | Publish measured results separately from targets |

For a short hackathon, finish milestones 1–4 on the prepared worksheet first. Clearly label prepared graph extraction, live speech and deterministic calculation separately. Then integrate fresh documents and video observations.

## 12. Test and release plan

| Test group | Minimum tests and expected outcome |
|---|---|
| Regression | The existing six unit tests keep passing with Prepared. Old code still reads answer, uncertain and citations. |
| PDF geometry | Native, scanned, mixed, rotated and two-column pages. Check captions, one-based page numbers, reading order and duplicate suppression. |
| Graph integrity | Repeated symbol across examples, mismatched units, broken references, disputed exponent and swapped styles. No unsupported comparison. |
| Reasoner | Verify the companion cases. Include x = 0, changed coefficients, operand reversal, equal values, ambiguous “this” and unrelated questions. |
| Retrieval | Require both supporting curves for comparisons. A page with only one matching label is insufficient. Confirm no evidence crossovers across owners or versions. |
| Audio | Silence, background speech, microphone denial, repeated keydown, Escape during permission request, duplicate final event, wrong sample rate and device loss. Zero answers after cancellation. |
| Accessibility | Keyboard-only flow, screen-reader browse and focus modes, no shortcut inside text inputs, remapping, visible mic state, typed fallback and no audio overlap. Test with actual learners before claiming benefit. |
| Source changes | Move from a video to a PDF during recognition, then ask “what about this?” The prior turn must not answer against the new source. |
| Metrics | Record entity-binding accuracy, numeric exact match, evidence coverage, unsupported-answer count, clarification success, question completion time and audio cancellation delay. Include sample counts. |

### PowerShell checks

Run in the extracted AI-only project. The first command exercises the existing demo. The second checks the companion contract examples with the standalone checker. It does not run speech or model inference.

```powershell
python -m unittest discover -s tests -v
python check_contract.py
```

### Technical references

- [W3C character-key shortcut requirements](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html)
- [Microphone permission, secure contexts and capture](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- [Amazon Transcribe streaming formats](https://docs.aws.amazon.com/transcribe/latest/dg/streaming.html)
- [Gemini video input and public YouTube URLs](https://ai.google.dev/gemini-api/docs/video-understanding)
