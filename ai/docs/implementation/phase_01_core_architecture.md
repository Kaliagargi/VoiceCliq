# Phase 01 — Core architecture and data contracts

## A. Executive summary

Phase 1 adds a versioned Python boundary for explicit live execution, with immutable typed request, focus, lesson, evidence, claim, answer and audio records. Configuration supplies model identifiers and positive resource limits. The facade validates source input, delegates to injected source analysis ports and checks the returned manifest against the authorised request before serialization. Prepared mode remains the default and its exact schema 2.0 runtime fixtures still pass.

This is the architecture and contract foundation. Both live source entry points have been exercised with mocked adapters. Graph construction, real source inference, neuro-symbolic execution, live speech, provider SDKs and credentials are later phases. Live ask and practice raise explicit `FeatureUnavailableError` after a scope check. No external package, weights, dataset or service was downloaded or invoked during this phase.

The source inventory identifies 36 new concrete functions/methods, 12 modified functions/methods and seven new abstract port signatures. The final regression suite has 67 passing tests, including the original six. All Phase 1 implementation commits are on the existing local `pipeline` branch under the Kaliagargi author and committer identity. Publication awaits the user's approval.

## B. Architecture

```mermaid
flowchart TD
    Consumer[Python integration or CLI] --> API[Pipeline facade]
    Config[PipelineConfig and RequestContext] --> API
    API --> Mode{Explicit execution mode}
    Mode -->|Prepared| Worker[worker.run]
    Worker --> PDF[Native PDFium extraction]
    Worker --> Prep[Existing Provider and prepared fixtures]
    Worker --> V2[Schema 2.0 dictionary validation]
    Mode -->|Live| LiveWorker[worker.run_live]
    LiveWorker --> Port{Injected source port}
    Port --> LP[PdfAnalysisPort]
    Port --> LV[VideoAnalysisPort]
    LP --> Manifest[Typed Lesson]
    LV --> Manifest
    Manifest --> Match[Scope, source, version and limit validation]
    Match --> V21[Schema 2.1 serialization]
    Worker --> Progress[StageReporter]
    LiveWorker --> Progress
    Progress --> Callback[Application callback]
    Progress --> Log[Structured diagnostic logger]
```

```mermaid
sequenceDiagram
    participant Caller as Authorised consumer
    participant P as Pipeline.live
    participant W as run_live
    participant A as Source adapter
    participant V as Manifest validator
    Caller->>P: Config, Context, LivePorts
    P->>P: Check mode and required methods
    Caller->>P: pdf(path/bytes) or youtube(url)
    P->>P: Validate input, allocate lesson ID
    P->>W: SourceRequest and canonical source
    W->>Caller: analyze_pdf or analyze_video stage
    W->>A: analyse source, request, progress
    A-->>W: Typed Lesson
    W->>Caller: validate_lesson stage
    W->>V: Compare owner, source, ID, version, language, limits
    alt Valid manifest
        V-->>W: Accepted structure
        W-->>Caller: Schema 2.1 JSON dictionary
    else Invalid manifest
        V-->>Caller: OutputValidationError
    end
```

```mermaid
flowchart LR
    I[Source input] --> C{Valid input and mode?}
    C -->|No| E[Typed configuration or input error]
    C -->|Yes| P[Call configured port]
    P --> T{Provider outcome}
    T -->|Timeout| ET[ProviderTimeoutError]
    T -->|Known pipeline error| PE[Propagate typed error]
    T -->|Other exception| EF[ProviderError]
    T -->|Manifest| V{Valid scope and structure?}
    V -->|No| EO[OutputValidationError]
    V -->|Yes| S[Serialize result]
    ET --> L[Safe failure type and elapsed time]
    PE --> L
    EF --> L
    EO --> L
```

Existing `Provider` and `Prepared` remain compatible. Phase 2 will supply scoped graph records and atomic publication; phase 3 will consume `Focus`, `Evidence`, `Claim`, `EvidenceLink` and `Answer`. Phase 4 will consume `AudioSpec`, `TurnMemory` and speech port interfaces. Phases 5 and 6 provide concrete source adapters. A future adapter must enforce actual provider policy, verify evidence, implement deadline and retry semantics, and publish a consistent graph before returning a manifest.

## C. Repository structure

```text
.env.example                   New process configuration template (no credentials)
pipeline/
  __init__.py                  Modified facade and prepared answer/practice validation
  config.py                    New version/limit constants and environment configuration
  contracts.py                 New validated immutable contract models and serializer
  errors.py                    New shared exception taxonomy
  ports.py                     New injectable live protocol definitions and registry
  progress.py                  New progress validation and structured logging
  sources.py                   Modified native PDF limits, new bounded read, URL validation
  validation.py                New prepared/live output checks
  worker.py                    Modified prepared assembly, new live dispatch
  providers.py                 Existing protocol and Prepared unchanged
  __main__.py                  Existing prepared CLI unchanged
contracts/                     Existing prepared and runtime JSON unchanged
examples/                      Existing worksheet and generator unchanged
tests/
  test_pipeline.py             Existing six regressions unchanged
  test_config.py               Configuration and errors
  test_contracts.py            Typed shared contract records
  test_lesson_contracts.py     Live manifest records and serialization
  test_ports.py                Required and optional dependency checks
  test_video_id.py             Valid and malformed YouTube URL cases
  test_pdf_input.py            Bounded reads, parsing and configurable limits
  test_output_validation.py    Prepared output validation and dispatch errors
  test_attach.py               Conflicting visual identities and owned data
  test_timeline.py             Ordered observations and decision validation
  test_document.py             Provider PDF block validation
  test_progress.py             Callback and safe logging
  test_live_validation.py      Live scope, source and limit matching
  test_live_worker.py          Mock dispatch, failure and timeout isolation
  test_pipeline_live.py        Public source entry points with mock adapters
  test_selection.py            Unique prepared selection and legacy partial pages
  test_ask.py                  Prepared question and answer type checks
  test_practice.py             Prepared prompt/key checks
docs/                          Updated architecture, contracts, status, registry, tests,
                               decisions, integration guide and this phase report
README.md                      Updated branch and integration information
requirements.txt               Existing pypdfium2 pin unchanged
```

## D. Function implementation catalogue

All functions below are implemented and locally tested, except the seven separately identified abstract port signatures. Commit abbreviations identify the foundation or the latest relevant change; the complete commit inventory is in section J. Constructor validation methods return `None` on success and reject malformed input. The table gives processing, dependencies, examples, errors, test coverage and performance/integration considerations for each function.

### Shared configuration and primitive contracts

| Function / file | Purpose, input → output, processing | Dependency and example | Error / unit test | Integration / complexity | Commit |
|---|---|---|---|---|---|
| `PipelineConfig.__post_init__` / config.py | Validate mode, non-blank model/version IDs and positive integer limits | stdlib dataclass; `PipelineConfig(mode="live")` | ConfigurationError for unsupported mode, bool/negative limit; `test_config_validation` | all modes, fixed field count O(1) | `49e9706` |
| `PipelineConfig.from_env` / config.py | Mapping or process environment → immutable config; parse known `DRISHTIAI_*` values | os, config validation; `from_env({"DRISHTIAI_MAX_PDF_PAGES":"7"})` yields 7 | ConfigurationError for malformed number; `test_environment` | explicit consumer setup, O(number of config fields) | `49e9706` |
| `require_text` / contracts.py | str,name → None; check nonblank without altering spelling | no external dependency; `require_text("−3", "raw")` | InputValidationError; `test_validators` | contract validator, O(text length) worst case | `a1856de` |
| `require_integer` / contracts.py | value,name,minimum → None; exact int and lower bound | e.g. `require_integer(0,"time_ms")` | rejects bool, float and negative; `test_validators` | timestamps, pages, counts; O(1) | `a1856de` |
| `require_number` / contracts.py | value,name → None; exact numeric type and finite float | math; `require_number(-3.5,"x")` | rejects bool/nonfinite; `test_validators` | geometry, coefficients, memory; O(1) | `a1856de` |
| `require_text_tuple` / contracts.py | tuple,name,unique → None; validate members and optional set uniqueness | require_text; `("a","b")` is valid | invalid list/duplicate; `test_validators` | immutable IDs; O(n) set memory | `a1856de` |
| `record_dict` / contracts.py | dataclass instance → JSON-ready dict; asdict then strict JSON encode/decode | dataclasses, json; `record_dict(AudioSpec())["sample_rate_hz"] == 16000` | invalid class/nonserializable data; `test_json_serialization` | all typed records; O(serialized size) | `a1856de` |
| `PdfLocation.__post_init__` / contracts.py | page,block,bbox → validated location; verify 1-based page and normalized non-empty rectangle | primitive validators; `PdfLocation(1,"b",(0,0,1,1))` | invalid bounds/page; `test_pdf_location` | evidence and focus; O(1) | `a1856de` |
| `VideoLocation.__post_init__` / contracts.py | time and optional end → validated absolute milliseconds | integer validator; `VideoLocation(0,8)` | negative/reversed time; `test_video_location` | timeline evidence; O(1) | `a1856de` |
| `RequestContext.__post_init__` / contracts.py | owner,session,allowlist,language,request ID → immutable context | text tuple; `RequestContext("o","s",("l",),"en","q")` | missing ID, invalid allowlist; `test_context_scope` | caller-supplied identity; O(allowlist length) | `a1856de` |
| `RequestContext.require_lesson` / contracts.py | lesson ID and owner scope → authorised check | context; `ctx.require_lesson("l","o")` | AccessDeniedError for wrong owner or lesson; `test_context_scope` | graph reads/future turns, O(allowlist length) | `a1856de` |
| `Focus.__post_init__` / contracts.py | ID,revision,item,Location,epoch,optional visual/x → pinned selection shape | typed Location; `Focus("l","r","b",PdfLocation(1,"b"),0,cursor_x=0)` | location mismatch, nonfinite x; `test_focus` | graph binds actual item in phase 2; O(1) | `a1856de` |
| `Evidence.__post_init__` / contracts.py | regional evidence, revision, method, version, state, content/provenance → validated record | Location; `Evidence("e",PdfLocation(1,"b"),"r","native","1","proposed",raw_text="−3")` | missing content, unknown state, missing video modality; `test_evidence` | graph persistence later; O(text) | `a1856de` |
| `Claim.__post_init__` / contracts.py | subject/predicate/typed literal/evidence/status/qualifiers → checked shape | primitive validators; `Claim("c","v","COEFF",-3,("e",),"proposed")` | invalid literal/evidence IDs; `test_claim` | graph relation checks Phase 2; O(evidence+qualifier IDs) | `a1856de` |
| `EvidenceLink.__post_init__` / contracts.py | evidence ID,location,revision → citation link | Location; `EvidenceLink("e",PdfLocation(1,"b"),"r")` | missing ID/location; `test_answer_and_evidence_link` | answer citations; O(1) | `a1856de` |
| `Answer.__post_init__` / contracts.py | status,text,speech,uncertainty,links,trace,revision,clarification → validated answer | EvidenceLink; answered `"4"` with evidence | inconsistent status, empty support, wrong revision; `test_answer_and_evidence_link` | Phase 3 semantic verification separate, O(citations+trace) | `a1856de` |
| `AudioSpec.__post_init__` / contracts.py | encoding/channels/rate/frame length → PCM format validation | integer checks; `AudioSpec()` | reject compressed/nonmono/wrong rate; `test_audio_spec` | Phase 4 audio transport; O(1) | `a1856de` |
| `AudioSpec.frame_bytes` / contracts.py | spec → full frame byte count by rate × duration × channels × 2 | `AudioSpec().frame_bytes == 3200` | invalid format prevented by constructor; `test_audio_spec` | PCM frame enforcement; O(1) | `a1856de` |
| `TurnMemory.__post_init__` / contracts.py | session/lesson/revision/entities/operation/x/expiry → checked memory shape | numeric/text checks; `TurnMemory("s","l","r",("a","b"),"COMPARE_AT",0,12345)` | invalid expiry/identifiers; `test_memory` | Phase 3 owns TTL and verified updates; O(entity count) | `a1856de` |

### Live lesson and port records

| Function / file | Purpose, input → output, processing | Dependency and example | Error / unit test | Integration / complexity | Commit |
|---|---|---|---|---|---|
| `QuadraticCoefficients.__post_init__` / contracts.py | a,h,k → finite nondegenerate quadratic representation | number validator; `(1,2,-3)` | a=0 rejected; `test_coefficients_and_visual` | preserves renderer parameters; O(1) | `5e5828a` |
| `Visual.__post_init__` / contracts.py | ID,kind,state,evidence,optional equation/coefs/range/step → validated visual | coefficients record; verified visual with evidence IDs | missing support/bad range/step; `test_coefficients_and_visual` | source adapters and graph; O(evidence IDs) | `5e5828a` |
| `PdfBlock.__post_init__` / contracts.py | ID,kind,text/description,visual/evidence refs → checked block | primitive validators; `PdfBlock("b","text",text="Readable")` | missing content; `test_block_and_page` | lesson reading order; O(evidence IDs) | `5e5828a` |
| `PdfPage.__post_init__` / contracts.py | one-based page number, tuple of blocks → checked page | PdfBlock; `PdfPage(1,(block,))` | empty blocks or page zero; `test_block_and_page` | manifest validation; O(block count) | `5e5828a` |
| `VideoMoment.__post_init__` / contracts.py | ID,time,basis,description,evidence,optional visual/end → checked moment | VideoLocation; `VideoMoment("m",0,"estimate","curve",("e",))` | invalid time or missing evidence; `test_moment_and_skipped` | safe pause cue, O(evidence IDs) | `5e5828a` |
| `SkippedObservation.__post_init__` / contracts.py | observation ID,reason → checked skipped item | text validator; `SkippedObservation("s","already spoken")` | blank reason; `test_moment_and_skipped` | timeline decision audit; O(text) | `5e5828a` |
| `Lesson.__post_init__` / contracts.py | scoped metadata and one source payload → structurally validated manifest; check source exclusivity, page order, timeline bounds and set references | typed page/moment/visual; PDF lesson with one page | wrong source, duplicate/unknown ID, invalid coverage; `test_pdf_lesson_and_serialization`, `test_video_lesson_and_serialization` | O(n log n) time for ordered timestamp comparison, O(n) sets | `5e5828a`, `c830d1e` |
| `Lesson.to_dict` / contracts.py | typed manifest → schema 2.1 dictionary; remove irrelevant source/absent optional fields, derive page count and safe pause cues | record_dict; one-page PDF adds `page_count=1` | malformed records fail construction/serialization; `test_absent_optional_fields_are_not_null_visual_references` | app compatibility, O(serialized size) | `c830d1e` |
| `SourceRequest.__post_init__` / ports.py | lesson ID, RequestContext, live config → valid source request | text/config/context; `SourceRequest("l",ctx,live_config)` | missing ID or prepared config; `test_source_request` | pass caller scope unchanged, O(1) | `c70a5bf` |
| `LivePorts.__post_init__` / ports.py | source adapters plus optional low-level adapters → checked registry | callable lookup; `LivePorts(pdf_adapter,video_adapter)` | missing or incompatible method; `test_ports_require_live_adapters` | fixed count, O(1); no default Prepared | `c70a5bf` |

The abstract `PdfAnalysisPort.analyze_pdf(bytes, request, progress) -> Lesson` and `VideoAnalysisPort.analyze_video(id, request, progress) -> Lesson` are implemented by mock adapters in tests. Optional interface signatures `VisualAnalysisPort.inspect_visual(crop_ref, context, config) -> tuple[Evidence,...]`, `RetrievalPort.retrieve(focus,query,context) -> tuple[Evidence,...]`, `IntentPort.parse_intent(text,glossary,memory,context,config) -> tuple[dict,...]`, `SpeechRecognitionPort.transcribe_stream(frames,spec,glossary,context,config) -> AsyncIterator[dict]` and `SpeechSynthesisPort.synthesise(text,voice,context,config) -> AsyncIterator[bytes]` are extension points. `test_optional_ports_accept_independent_adapters` exercises dependency injection; actual provider logic and validated intent/transcript schemas are scheduled for their respective phases. These signatures are excluded from the 36 concrete implementation count.

### Pipeline, ingestion, validation and progress functions

| Function / file | Purpose, input → output, processing | Dependency and example | Error / unit test | Integration / complexity | Commit |
|---|---|---|---|---|---|
| `StageReporter.__init__` / progress.py | callback or None → reporter; callable check | ProgressCallback; `StageReporter(events.append)` | ConfigurationError; `test_invalid_callback_and_stages` | pipeline default; O(1) | `b4b2e17` |
| `StageReporter.__call__` / progress.py | stage → log plus callback; slug regex and bounded length | logging/re; reporter `("validate_lesson")` | invalid name or caller callback error; `test_valid_stage_callback_and_log`, `test_callback_failure_propagates` | no source/question payload, O(stage length) | `b4b2e17` |
| `video_id` / sources.py | URL → canonical ID; exact HTTPS host and ID regex, reject duplicate query IDs | urllib, regex; `https://youtu.be/abcdefghijk` → ID | InputValidationError for bad URL; `test_video_id` | both modes; O(URL length) | `295709f` |
| `read_pdf_source` / sources.py | bytes/path, limit → bytes; bounded read limit+1, size and header check | Path, config; `read_pdf_source(b"%PDF-1.7")` | invalid type/header/oversize, file OSError; `test_pdf_input` | both modes; O(input bytes), bounded read | `d3f9de4` |
| `extract_pdf` / sources.py | bounded bytes and limits → page/text dicts; PDFium lock, page and native character checks | pypdfium2; sample yields one page | malformed/encrypted PDF, page limits; `test_extract_pdf`, `test_configured_prepared_pdf_limits_are_applied` | prepared parser, O(pages+text), serialized native access | `9295a81` |
| `validate_prepared_lesson` / validation.py | assembled dict → structural validation; check header, shape, unique IDs, visuals/schedules, strict JSON | primitive validators, json; runtime fixtures pass | OutputValidationError; `test_output_validation` | prepared worker, O(items + JSON size) | `130ab4c` |
| `validate_live_lesson` / validation.py | typed lesson, request, kind, optional video ID → scope and quota checks | SourceRequest and Lesson; validate matching owner/ID/version | OutputValidationError on wrong identity/source/bounds; `test_live_validation` | live worker, O(PDF text) or O(1) video metadata | `cd27c88` |
| `attach` / worker.py | record, visual map, source field/ID → modified owned record and map | deepcopy, source refs; identical repeated visual ID accepted and both items retain refs | conflict/untyped ID, proposed visual marked unclear; `test_attach` | legacy output first source field kept, O(visual content per occurrence) | `2a2f0ac` |
| `timeline` / worker.py | ID/provider/stage → prepared payload; prevalidate observations, sort, copy descriptions and attach visuals | Provider, attach, progress; out-of-order input yields ordered moments | invalid timestamp/skip reason/decision; `test_timeline` | O(n log n), bounded by adapter output | `150ffb9`, `ec53612` |
| `document` / worker.py | PDF bytes/provider/stage/config → pages and visuals; native extraction, copied page and candidate blocks | extract_pdf, attach; sample has 3 blocks | malformed provider blocks, configured limits; `test_document`, `test_pdf_input` | O(pages+content), serialized PDFium | `522380a`, `9295a81`, `ec53612` |
| `run` / worker.py | uid,kind,source,provider,stage,config → schema 2.0 lesson; dispatch then validate | document/timeline/validation; default Pipeline uses it | wrong type/mode or invalid result; `test_output_validation`, baseline tests | mode separation, cost follows source | `ec53612` |
| `run_live` / worker.py | canonical source,SourceRequest,LivePorts,stage → schema 2.1 dict; one port call, validate then serialize, record elapsed status | adapters, validate_live_lesson; mock PDF and video | typed timeout/provider/output/input failures; `test_live_worker` | synchronous injected I/O, O(manifest) plus adapter time; adapter owns deadline enforcement | `e3721c0` |
| `Pipeline.__init__` / __init__.py | provider,callback,optional config/context/ports → configured instance; enforce mode and callable interfaces | config, ports, StageReporter; `Pipeline()` uses Prepared | conflicting dependencies/bad provider; `test_construction_is_explicit` | fixed count, O(1) | `d2608a1` |
| `Pipeline.live` / __init__.py | explicit config,context,ports,callback → live instance | constructor; `Pipeline.live(PipelineConfig(mode="live"),ctx,ports)` | missing/wrong mode or ports; `test_construction_is_explicit` | no prepared Provider instance; O(1) | `a159a86` |
| `Pipeline.pdf` / __init__.py | path/bytes → lesson; bounded read, uuid, dispatch | read_pdf_source, run/run_live; sample in each test | invalid/oversize input; `test_live_pdf_routes_actual_bounded_bytes_and_identity`, `test_pdf_input` | O(bounded input) plus source worker | `a159a86`, `9295a81` |
| `Pipeline.youtube` / __init__.py | URL → lesson; canonical ID and UUID then dispatch | video_id, run/run_live; mock receives requested ID | malformed URL; `test_live_video_routes_canonical_id` | O(URL length) plus source worker | `a159a86` |
| `Pipeline._resolve` / __init__.py | prepared lesson/item ID → exactly one item and source location; check source and membership | worker.items, integer validation; historical page9 still resolves | unknown/ambiguous ID, bad location, live schema; `test_selection` | O(n) item scan; graph lookup in Phase 2 | `7b81bac` |
| `Pipeline.ask` / __init__.py | prepared lesson/item/question → answer,uncertain,citations; check text and tutor result | _resolve and tutor; empty question returns legacy uncertain | wrong type, live unavailable/scope denied; `test_ask`, `test_live_question_and_practice_cannot_fall_back` | actual grounded answer later; O(n) selection | `0adf2bb` |
| `Pipeline.practice` / __init__.py | prepared lesson/item → prompt/key/citation or None; validate result pair | _resolve and practice; sample key remains `"2"` | invalid pair, unknown item, live unavailable/scope denied; `test_practice` | protect private key, O(n) selection | `42abe76` |

The exception classes are ordinary subclasses of `ValueError`, so legacy catches still work. `ConfigurationError`, `InputValidationError`, `OutputValidationError`, `AccessDeniedError`, `ProviderError`, `ProviderTimeoutError` and `FeatureUnavailableError` distinguish failure categories. `test_error_compatibility` and the corresponding negative integration tests exercise these errors. `ProviderTimeoutError` describes a deadline reported by the adapter; no thread termination is attempted by core orchestration.

## E. Input/output contracts

The prepared public shape remains identical to `contracts/runtime_pdf.json` and `contracts/runtime_youtube.json` with a random lesson ID. Existing `Pipeline.ask` produces the same example:

```json
{"answer":"At x equals two, the lowest y value is negative three.","uncertain":false,"citations":[{"page":1,"block_id":"p1_curve_5"}]}
```

An explicit live configuration binds a caller-provided owner, session, allowed lesson IDs, language and request ID. The source adapter receives a newly assigned lesson ID, request context, immutable config and progress callback. A manifest must include the scoped owner, source and graph revisions, version, source type, visuals, capability/warning lists and coverage. A live PDF includes ordered pages/blocks; YouTube includes known duration, canonical ID, ordered moments and skipped observations. The source identity and revision field shapes are checked before output. Graph persistence, source-to-graph revision linkage and evidence-ID existence verification remain Phase 2 duties.

Example of a typed selection and its actual JSON-ready shape:

```python
from pipeline.contracts import Focus, PdfLocation, record_dict
focus = Focus("lesson-1", "rev-1", "b1", PdfLocation(1, "b1"), 0, "curve-g", 0)
print(record_dict(focus))
```

```json
{"lesson_id":"lesson-1","revision":"rev-1","item_id":"b1","location":{"page":1,"block_id":"b1","bbox":null},"selection_epoch":0,"visual_id":"curve-g","cursor_x":0}
```

This is a typed boundary example with illustrative identifiers, not evidence of a processed worksheet. `AudioSpec().frame_bytes` is 3200. `record_dict` serializes typed records to strict JSON-ready dictionaries. Records can be constructed with typed nested objects; dedicated deserialization from arbitrary JSON, graph resolution and formal external schema files are future integration work. See [data contracts](../DATA_CONTRACTS.md).

## F. Execution walkthrough

Prepared PDF execution uses `Pipeline(progress=print).pdf("examples/curves.pdf")`. `PipelineConfig` defaults to prepared mode. `read_pdf_source` bounds the file read and checks the PDF header. `worker.run` calls `document`, which extracts local native text and invokes the existing Prepared page inspection. Candidate blocks are copied, visuals attached, references validated and schema 2.0 emitted. The CLI smoke check showed the three original progress stages and one physical page. Existing `ask` and `practice` resolve a unique selected item and preserve their dictionary contracts.

The mock integration test `test_live_pdf_routes_actual_bounded_bytes_and_identity` constructs `Pipeline.live(config, context, ports)`, reads actual sample bytes, passes them to a mock adapter and validates the returned typed Lesson. The observed stages are `analyze_pdf`, `read_pdf`, `validate_lesson`. Its result contains schema `2.1`, mode `live`, the generated lesson ID, mock adapter revision `adapter-rev`, graph revision `adapter-graph` and one block with the mock text `Mock adapter output`. In live video integration the port receives `abcdefghijk` from `https://youtu.be/abcdefghijk?t=9` and the declared returned duration is 100 ms. Both tests exercise local adapter injection and structural validation. No API or graph was accessed by those mocks.

## G. Algorithms and engineering decisions

Immutable dataclasses with explicit validation were chosen to use Python's standard library and retain interoperable dictionary output. This avoids an additional dependency on the current Windows/4 GB VRAM environment. There are separate prepared and live worker dispatch paths because the original provider combines fixture observation and fixed question responses, while the future live graph requires scoped source and evidence records. The existing exact runtime JSON remains the compatibility target. Valid legacy seed records with sparse physical page subsets remain resolvable for `ask` and `practice`; validation of newly generated PDF lessons requires consecutive pages.

The configuration's model IDs are optional because source adapters are caller-injected, and real providers may require different credentials. `.env.example` contains only configuration keys. Environment mapping must be explicitly loaded by `PipelineConfig.from_env`; no automatic `.env` loading or external package is needed. Prepared analysis version stays `pipeline-1`; `analysis_version` in live configuration defaults to `pipeline-2` and is checked against the output. Coverage is a normalized 0–1 value provided by the source adapter rather than a measured extraction metric. Provider verification and graph publication are separate responsibilities from record shape validation.

Visual references are deduplicated by ID with conflict detection; equivalent repeated prepared visuals retain the first compatibility source field while each item references the visual. Live evidence and graph claims will preserve full source mentions in Phase 2. `timeline` validates before sorting, including skipped observations, O(n log n). Lesson validation uses unique ID sets and scans structures; strict JSON checks add time proportional to serialized data. No semantic provider or GPU operation was necessary. The core does not retry a live adapter automatically because it might have published data before failing; atomic/idempotent revision storage and retry policy belong with the graph/source adapters.

## H. Test report

Actual final implementation regression execution:

```powershell
python -m unittest discover -s tests -v
```

```text
----------------------------------------------------------------------
Ran 67 tests in 0.165s

OK
```

67 passed, 0 failed, 0 skipped. Original tests remained unchanged. Each work unit ran its focused `python -m unittest discover -s tests -p <test_file> -v` command and a full regression suite before its local commit. The final additional test after the 66-test verbose run checks direct worker mode/source errors. Test breakdown:

| Module | Cases passed | Main coverage |
|---|---:|---|
| test_pipeline.py | 6 | Exact legacy output, invalid sources, provider substitution, selection, practice |
| test_config.py | 4 | Config/env parsing and exception compatibility |
| test_contracts.py | 11 | Primitive values and typed evidence, context, answer, audio, memory |
| test_lesson_contracts.py | 6 | Manifest structure and JSON round-trip |
| test_ports.py | 3 | Required and optional interfaces |
| test_video_id.py | 2 | HTTPS URL variants, ambiguous IDs and spoofed hosts |
| test_pdf_input.py | 4 | Bounds, missing file, malformed PDF, configured limits |
| test_output_validation.py | 5 | Legacy outputs, structural checks and mode guards |
| test_attach.py | 2 | Visual conflict, unresolved visuals and copies |
| test_timeline.py | 3 | Sort and validation before adapter calls, malformed decisions |
| test_document.py | 2 | PDF block validation and owned copies |
| test_progress.py | 3 | Callback, slug, logging and failure propagation |
| test_live_validation.py | 2 | Manifest binding and quotas |
| test_live_worker.py | 4 | Mock adapter dispatch, output failure and timeout |
| test_pipeline_live.py | 4 | Mock facade integration, mode/scope rejection |
| test_selection.py | 2 | Historic fixture, unique/invalid selection |
| test_ask.py | 2 | Legacy empty input and malformed tutor result |
| test_practice.py | 2 | Practice result shape and missing selection |

Also executed `python -m compileall -q pipeline tests`, `python -m pipeline pdf examples/curves.pdf --verbose`, and `python -m pipeline youtube 'https://youtu.be/OU3XJsNX6HI' --verbose`; both CLI smoke checks emitted schema 2.0 with the original stage names. Mocked integrations are explicitly categorised above. Live provider tests, unseen live extraction, graph transactions, real reasoning, audio and evaluation datasets have not started. No provider failures or tests were hidden or skipped.

## I. Performance report

The final observed local regression suite duration was 0.165 seconds for 67 tests. The Phase 0 run was 0.185 seconds for six tests. These are aggregate independent runs. The default limits remain 20 MiB, 20 PDF pages and 50,000 native characters per page. `run_live` emits elapsed milliseconds and failure class through the Python logger without source or learner text. Provider latency, memory peak, token consumption, cost, speech finalization, live accuracy, caching and p50/p95 latency remain unmeasured. No live service was called. The only native parsing measured indirectly is the local bundled PDF inside the tests.

## J. Git report

Target branch `pipeline`, remote `git@github.com:vedshreepund/DrishtiAI.git`. Phase 0 remote tip `8e95fa3e753538683b19662c767a105a5c9e6105` was verified before work and remained the live remote tip during Phase 1. All local commits in the phase use `Kaliagargi <183256171+Kaliagargi@users.noreply.github.com>` as author and committer. The user requires approval before push.

| Commit | Message | Associated functions/files |
|---|---|---|
| `49e9706` | feat(core): define versioned configuration and pipeline errors | config.py, errors.py, .env.example, test_config.py |
| `a1856de` | feat(contracts): add typed request, focus, evidence, answer and voice records | contracts.py primitive and common records, test_contracts.py |
| `5e5828a` | feat(contracts): validate and serialize live lesson manifests | contracts.py lesson records, test_lesson_contracts.py |
| `c70a5bf` | feat(providers): define explicit injectable live provider ports | ports.py SourceRequest, LivePorts and protocols, test_ports.py |
| `295709f` | fix(sources): validate malformed and ambiguous YouTube inputs | sources.py video_id, test_video_id.py |
| `d3f9de4` | feat(sources): enforce bounded PDF input and typed validation errors | sources.py read_pdf_source/extract_pdf, test_pdf_input.py |
| `130ab4c` | feat(worker): validate assembled prepared lesson outputs | validation.py, worker.run, test_output_validation.py |
| `2a2f0ac` | fix(worker): reject conflicting prepared visual identities | worker.attach, test_attach.py |
| `150ffb9` | fix(worker): validate video observations before sorting and describing | worker.timeline, test_timeline.py |
| `522380a` | fix(worker): validate provider PDF blocks and preserve input ownership | worker.document, test_document.py |
| `b4b2e17` | feat(core): report progress through validated callbacks and logging | progress.py StageReporter, test_progress.py |
| `c830d1e` | fix(contracts): preserve optional navigation fields in live serialization | Lesson validation/serialization, test_lesson_contracts.py |
| `cd27c88` | feat(validation): bind live manifests to authorised requests and limits | validate_live_lesson, test_live_validation.py |
| `e3721c0` | feat(worker): orchestrate explicit live sources and isolate provider failures | worker.run_live, errors.ProviderTimeoutError, test_live_worker.py |
| `a159a86` | feat(pipeline): expose explicit live construction and source routing | Pipeline constructor/live/pdf/youtube and live ask/practice guards, test_pipeline_live.py |
| `7b81bac` | fix(pipeline): validate unique prepared lesson selections | Pipeline._resolve, test_selection.py |
| `0adf2bb` | fix(pipeline): validate prepared question inputs and tutor answers | Pipeline.ask, test_ask.py |
| `42abe76` | fix(pipeline): validate prepared practice prompt and key contracts | Pipeline.practice, test_practice.py |
| `9295a81` | fix(config): apply explicit prepared PDF resource limits through dispatch | extract_pdf, document, run, Pipeline.pdf, test_pdf_input.py |
| `d2608a1` | fix(pipeline): validate legacy provider interface on construction | Pipeline.__init__, test_pipeline_live.py |
| `ec53612` | fix(worker): enforce prepared dispatch mode and source types | worker.run and worker function signatures, test_output_validation.py |

This report and the living documentation will be committed together. The report cannot contain its own final commit hash. The phase publication is pending; the completion summary provides the local report commit and remote verification. To verify after approval, compare `git rev-parse HEAD` with `git ls-remote origin refs/heads/pipeline`.

## K. Limitations and technical debt

- Phase 1 validates typed shape and source-request consistency. It cannot independently confirm a provider's claimed evidence or graph revision exists until Phase 2. Model outputs must never set their own approval flags; future extraction adapters must separate candidate evidence from trusted review and graph publication.
- Configured live page/text/duration limits are checked on the returned manifest and byte limit before dispatch. Concrete adapters must enforce their limits before expensive operations. PDF parseability/encryption/page validation inside live ingestion belongs to the real PDF adapter; native prepared parsing already validates these.
- `RequestContext` trusts the caller's authenticated identity and explicit allowlist. A new ingestion creates a lesson ID; an authorised caller must include that ID in subsequent read contexts. Actual store-level access and deletion semantics are Phase 2 tasks.
- Live `ask_detailed`, `get_evidence`, streaming turns and practice are scheduled for Phases 2–4 and 7. Current live ask/practice report unavailable and cannot reach Prepared.
- Optional intent and ASR ports currently expose candidate dictionaries at adapter boundaries; validated intent/transcript schemas and cancellation follow in their implementation phases.
- The 2.1 manifest serializer keeps absent optional navigation fields absent and provides safe pause cues. It does not yet expose arbitrary table/formula/diagram-specific records or temporal supersession relationships.
- Live timeout errors are adapter-reported; no unsafe synchronous thread cancellation or unverified retry is introduced. Scoped idempotence/retry is deferred until graph and provider operations have concrete transaction semantics.
- No semantic correctness, real inference accuracy, external dependency pricing, latency or learner accessibility benefit is claimed.

## L. Run it yourself

PowerShell from the existing project:

```powershell
Set-Location 'C:\Users\gargi\Downloads\pics\DrishtiAI'
git branch --show-current
python --version
python -m pip show pypdfium2
python -m unittest discover -s tests -v
python -m unittest discover -s tests -p test_pipeline_live.py -v
python -m unittest discover -s tests -p test_live_worker.py -v
python -m compileall -q pipeline tests
python -m pipeline pdf examples/curves.pdf --verbose
python -m pipeline youtube 'https://youtu.be/OU3XJsNX6HI' --verbose
git log --format='%h %an <%ae> %s' 8e95fa3..HEAD
```

Expected: `pipeline`, 67 passing tests, all Phase 1 local commits with Kaliagargi identity, and legacy schema 2.0 CLI output. The two focused live test modules use in-process mock adapters; no credentials or network needed. `PipelineConfig.from_env()` can read process environment values from the supplied `.env.example` key names. The application must inject concrete `LivePorts` when invoking `Pipeline.live`; real adapters are later phases. No package installation is necessary in the tested environment.

## M. Next phase readiness

The next dependency is a scoped, persistent graph foundation. Phase 2 should implement GraphStore, SQLite revision scope keys, deterministic nodes and evidence-linked claims, validation (including contradiction, bounds and domain checks), atomic publication and bounded retrieval. Use prepared worksheet graph fixtures with exact logical anchors and explicit uncertain geometry. The typed `RequestContext`, `Focus`, `Evidence`, `Claim`, `Lesson` and `EvidenceLink` records and the source adapter interfaces are ready to be integrated. Verify source-revision isolation and complete-versus-failed build behavior, then connect `get_evidence` and graph retrieval. Phase 2 is awaiting the phase checkpoint and has not started.
