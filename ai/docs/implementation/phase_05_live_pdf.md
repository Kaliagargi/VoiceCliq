# Phase 05 — Live PDF processing

## A. Executive summary

Phase 5 implements bounded PDF validation and native PDFium extraction of glyph text and measured page geometry, page-level layout and reading order, raster and vector region handling, OCR routing, table and equation candidates, visual and diagram relationships, caption and continued-caption proposals, reviewed graph facts, accessible descriptions and atomic publication of source evidence and navigation.

The bundled worksheet is processed from its actual PDF bytes. Independently controlled visual review confirms solid f and dashed g line styles and units. The checked reasoner answers the deictic comparison at x=3 with four units higher and verifies citations to actual measured source regions. A subsequent voice turn asking at x=1 gives four units higher. The end-to-end release scenario uses mocked ASR and visual review with native PDF extraction and deterministic checked reasoning.

Fourteen dedicated PDF tests, ten dedicated video tests, two cross-source and voice release tests, plus the full regression suite of 201 tests passed. The PDF and video implementations were developed concurrently with shared source manifest persistence. All commits remain local on pipeline under Kaliagargi. Real OCR/vision and cloud review remain unverified.

## B. Architecture

```mermaid
flowchart TD
    PDF[Bounded PDF source] --> DOC[Parseability and source hash]
    DOC --> PAGE[Page size, rotation and object bounds]
    PAGE --> GLYPH[Native glyphs, text and measured boxes]
    PAGE --> REGION[Raster/vector and text region detection]
    GLYPH --> REGION
    REGION --> ROUTE[Native, OCR or mixed routing]
    ROUTE --> OCR[Optional OCR proposal and separate reviewer]
    OCR --> MERGE[Position/text reconciliation]
    GLYPH --> MERGE
    MERGE --> ORDER[Conservative reading order and caption candidates]
    ORDER --> VISION[Optional structured figure/table proposals and separate review]
    ORDER --> MATH[Restricted equation extraction]
    MATH --> GRAPH[Scoped source evidence, reviewed facts and proposed relations]
    VISION --> GRAPH
    GRAPH --> VALID[Manifest/index validation]
    VALID --> PUBLISH[Atomic graph and typed lesson publication]
    PUBLISH --> FOCUS[Logical or physical selection and frozen revision]
    FOCUS --> REASON[Checked symbolic reasoning and citations]
```

Graph and lesson remain scoped to the authenticated owner and lesson ID. Physical page boxes use an upright top-left origin in normalized coordinates. Logical per-series selections use the measured shared figure rectangle and distinct navigation/visual identities, preserving the underlying physical source.

## C. Repository structure

| File | Responsibility |
|---|---|
| pipeline/live/pdf.py | Source validation, PDFium page/glyph/crop geometry, candidate parsing, review, ordered graph/lesson assembly and LivePdfAnalysis |
| pipeline/graph/schema.py, build.py, integrity.py, store.py | Optional full typed lesson in graph manifest, identity and evidence reference validation, persistent publication/reuse |
| pipeline/contracts.py, pipeline/__init__.py | Immutable record round trip and explicit authorised source lesson IDs |
| tests/test_live_pdf.py | Native extraction, geometry and controlled provider unit/integration tests |
| tests/test_live_sources.py | Concurrent PDF and video publication, independent source citations and actual worksheet/controlled voice release scenario |

## D. Function implementation catalogue

The source implementation uses PDFium native functions and deterministic local geometry. Injected OCR, figure interpretation and reviewer boundaries are MOCK_TESTED. The module keeps its functions in execution order and uses internal helpers for geometry, evidence and claim assembly.

### `pipeline.live.pdf` · b201b19

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `_box` | normalized rectangle → validated coordinate tuple | test_live_pdf | IMPLEMENTED |
| `_union` | measured rectangles → union | test_live_pdf | IMPLEMENTED |
| `_area` | rectangle → area | test_live_pdf | IMPLEMENTED |
| `_overlap` | rectangles → intersection area | test_live_pdf | IMPLEMENTED |
| `_near` | boxes and gap → geometric proximity | test_live_pdf | IMPLEMENTED |
| `_vector_regions` | vector extents → bounded figure/table regions | test_live_pdf | IMPLEMENTED |
| `Span.__post_init__` | text, geometry, provenance and confidence → validated span | test_live_pdf | IMPLEMENTED |
| `Region.__post_init__` | kind, box and spans → validated region | test_live_pdf | IMPLEMENTED |
| `CropRef.to_page_box` | crop coordinates → normalized physical page rectangle | test_live_pdf | IMPLEMENTED |
| `read_pdf` | source and config → validated bytes, SHA-256 and page count | test_live_pdf | IMPLEMENTED |
| `_upright` | native PDF extent/rotation/box → upright normalized geometry | test_live_pdf | IMPLEMENTED |
| `inspect_page` | document and one-based page → native counts, dimensions, rotation, object bounds | test_live_pdf | IMPLEMENTED |
| `extract_spans` | document and page metadata → original glyph/spans and offsets | test_live_pdf | IMPLEMENTED |
| `render_region` | document/page/box/scale → bounded RGB crop | test_live_pdf | IMPLEMENTED |
| `detect_regions` | native/OCR spans and objects → conservative page regions | test_live_pdf | IMPLEMENTED |
| `route_ocr` | region and spans → native, mixed or OCR | test_live_pdf | IMPLEMENTED |
| `merge_spans` | native/OCR spans → deduplicated text with conflicts | test_live_pdf | IMPLEMENTED |
| `order_blocks` | measured regions → deterministic reading order | test_live_pdf | IMPLEMENTED |
| `parse_equation` | raw expression/glyph geometry → normalized candidate, coefficients and speech | test_live_pdf | IMPLEMENTED |
| `TableCell.__post_init__` | row/column/extent/box/text/unit/flags → validated cell | test_live_pdf | IMPLEMENTED |
| `extract_table` | crop-relative cells → measured page cells with overlap checks | test_live_pdf | IMPLEMENTED |
| `FigureCandidate.__post_init__` | description/labels/axes/series/arrows/cells/units → bounded candidate | test_live_pdf | IMPLEMENTED |
| `link_mentions` | ordered regions → unique nearby caption/figure proposals | test_live_pdf | IMPLEMENTED |
| `describe_block` | region/approved candidate → accessible description or uncertain fallback | test_live_pdf | IMPLEMENTED |
| `_figure_evidence` | candidate → evidence text preserving labels/styles/units/arrows | test_live_pdf | IMPLEMENTED |

### `pipeline.live.pdf` · b201b19

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `OCRPort.extract` | crop and request → OCR spans | test_live_pdf, test_live_sources | MOCK_TESTED |
| `FigurePort.inspect` | crop/caption/context/request → structured figure candidate | test_live_pdf, test_live_sources | MOCK_TESTED |
| `ReviewPort.approve` | candidate/crop/request → independent review decision | test_live_pdf, test_live_sources | MOCK_TESTED |
| `ocr_region` | crop/request/port/reviewer → validated transformed OCR spans | test_live_pdf, test_live_sources | MOCK_TESTED |
| `inspect_figure` | crop/context/request/port → bounded typed visual/table candidate | test_live_pdf, test_live_sources | MOCK_TESTED |
| `reconcile_claims` | candidate/crop/request/reviewer → accepted flag after consistency checks | test_live_pdf, test_live_sources | MOCK_TESTED |
| `LivePdfAnalysis.__init__` | store and versioned adapters/retry tag → live PDF source adapter | test_live_pdf, test_live_sources | MOCK_TESTED |
| `LivePdfAnalysis._extract_page` | document/page/request/warnings → bounded ordered block candidates | test_live_pdf, test_live_sources | MOCK_TESTED |
| `LivePdfAnalysis.analyze_pdf` | data/request/progress → exact cached or newly published Lesson | test_live_pdf, test_live_sources | MOCK_TESTED |
| `assemble_document` | page blocks/warnings/store/build/request/versions → scoped graph and typed manifest | test_live_pdf, test_live_sources | MOCK_TESTED |
| `assemble_document.node` | kind, anchor, parent and attributes → stable scoped graph node | test_live_pdf, test_live_sources | MOCK_TESTED |
| `assemble_document.evidence` | block/source text and geometry/review → scoped evidence ID | test_live_pdf, test_live_sources | MOCK_TESTED |
| `assemble_document.relation` | subject/predicate/evidence/target → proposed or reviewed edge | test_live_pdf, test_live_sources | MOCK_TESTED |

### `pipeline` · d2b5af5

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `Pipeline._source_lesson_id` | optional lesson ID and caller context → authorized or generated request identity | test_pipeline_live, test_live_sources | IMPLEMENTED |
| `Pipeline.pdf` | source and optional authorised lesson ID → prepared or live Lesson dict | test_pipeline_live, test_live_sources | IMPLEMENTED |
| `Pipeline.youtube` | URL and optional authorised lesson ID → prepared or live timeline dict | test_pipeline_live, test_live_sources | IMPLEMENTED |

### `pipeline.contracts` · 47a558c

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `VideoMoment.__post_init__` | moment and scheduling metadata → checked timing | test_lesson_contracts, test_graph_publication | IMPLEMENTED |
| `Lesson.__post_init__` | source-specific typed records and timing → validated manifest | test_lesson_contracts, test_graph_publication | IMPLEMENTED |
| `Lesson.to_dict` | typed Lesson → compatible schema 2.1 JSON payload | test_lesson_contracts, test_graph_publication | IMPLEMENTED |
| `Lesson.from_record` | persisted raw typed representation → restored Lesson | test_lesson_contracts, test_graph_publication | IMPLEMENTED |

### `pipeline.graph.schema` · 47a558c

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `GraphManifest.__post_init__` | navigation/coverage/warnings/optional lesson → validated graph manifest | test_graph_publication, test_live_sources | IMPLEMENTED |

### `pipeline.graph.build` · 47a558c

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `manifest_from_lesson` | typed lesson or prepared fixture → navigation projection and optional full lesson | test_graph_publication, test_live_sources | IMPLEMENTED |

### `pipeline.graph.store` · 47a558c

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `SQLiteGraphStore._manifest_from_row` | revision row → typed manifest including saved lesson | test_graph_publication, test_live_sources | IMPLEMENTED |
| `SQLiteGraphStore.set_manifest` | authorised build and manifest → staged validated full lesson | test_graph_publication, test_live_sources | IMPLEMENTED |

### `pipeline.graph.integrity` · 47a558c

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `validate_graph` | snapshot → validation report checking stored lesson evidence references | test_graph_publication, test_live_sources | IMPLEMENTED |

Native PDF parsing validates the original bytes, checks page count and encryption, and hashes the source. PDFium processes each page under the existing library lock. Original glyphs retain measured position, character offset and font size when available. The upright transform maps bottom-left native geometry into top-left normalized box coordinates with rotation and clipping. Raster rendering caps pixel count and computes exact crop pixel bounds and page-space transforms.

Layout is conservative geometry-based classification. Text regions preserve headings, equation lines, captions and footnotes. Nearby vector lines may produce a table grid or figure region. Image-only and uncertain regions route to OCR or receive a readable fallback. OCR proposals have their crop-specific boxes transformed back into page coordinates. Text/position matches are deduplicated. Conflicting signs or competing readings remain disputed, and unaccepted OCR text is excluded from public block text and searchable content.

Equation candidates retain raw text, normalized minus and superscript notation, and restricted vertex-form coefficients where syntactically supported. Unsupported expressions remain readable without invented arithmetic. A reviewed table preserves header labels, merged extent, blank versus zero, units and per-cell source boxes. Conflicts are withheld from accepted numeric claims. Reviewed figures retain axes, labels, series/styles/units and directed arrows. A curve label links to a uniquely matching native equation within the page scope. Proximity caption association and explicit continued-caption matches on adjacent pages remain proposed relations awaiting independent semantic review.

The analyzer uses a source digest and version tuple for immutable revision identity. Partial provider errors are announced as warnings. A caller can use retry_tag for a fresh attempt without deleting the earlier revision. A completed graph and typed Lesson publish together. Matching revisions return the saved lesson with the same navigation and evidence IDs.

## E. Input/output contracts

```python
from pipeline.live.pdf import LivePdfAnalysis
from pipeline.ports import LivePorts
from pipeline import Pipeline

pdf = LivePdfAnalysis(store, ocr=ocr_adapter, vision=vision_adapter,
                      reviewer=trusted_reviewer, provider_version="ocr-vision-v1",
                      review_version="review-v1")
ai = Pipeline.live(config, ctx, LivePorts(pdf, video_adapter,
                   retrieval=graph_access, evidence=graph_access, reasoning=reasoner))
lesson = ai.pdf("examples/curves.pdf", lesson_id="worksheet")
```

The lesson ID must be in RequestContext.allowed_lesson_ids. For native-only processing, LivePdfAnalysis(store) produces measured source text and explicit fallback for regions requiring OCR or vision.

An actual accepted native span from the bundled worksheet reads:

```text
f(x) = (x - 2)^2 - 3
```

Its equation candidate produces the typed coefficient tuple (1, 2, -3). The second native equation reads g(x) = 5(x - 2)^2 - 3 and has coefficients (5, 2, -3).

Example crop-local provider table cell:

```json
{
  "row": 0,
  "column": 0,
  "box": [0.0, 0.0, 1.0, 0.3],
  "text": "Mass kg",
  "row_span": 1,
  "column_span": 2,
  "unit": "kg",
  "row_header": false,
  "column_header": true
}
```

The OCR and figure ports produce typed candidates with physical crop-relative geometry. The review port is a separate versioned adapter. Evidence retains the normalized page location, raw source excerpt, extraction method and model/reviewer provenance. Logical curve anchors reference the shared measured figure rather than inventing a precise per-curve crop.

A successful public lesson has schema_version 2.1, mode live, owner/lesson/revision and ordered pages/blocks. Each visual, text or graph-backed item references source evidence. The full typed lesson is persisted with GraphManifest for exact reopening.

## F. Execution walkthrough

1. Read the bundled one-page curves.pdf. PDFium validates the bytes, identifies native equation text, and measures the page and vector plot geometry.
2. Extract original f and g vertex-form equations with signs and grouping. Render the measured figure region and pass it with nearby native context to the controlled visual adapter.
3. The separate controlled reviewer accepts the candidate's solid f and dashed g styles and explicit unitless units. Graph assembly publishes the figure, distinct logical curve anchors using its measured box, accepted style facts, both native expressions and coefficients, and reviewed DEFINED_BY links.
4. Select the dashed logical item at x=3. The checked reasoner resolves "this one" to g and "the solid one" to f. It calculates g(3)=2 and f(3)=-2, verifies the four-unit difference and returns accepted citations for both equations and the visual style.
5. A controlled speech stream receives one validated raw PCM frame, emits an interim then the final phrase "How much higher is this one than the solid one?". Only the final question dispatches. The terminal Answer says four units higher and provides speech-ready text. Asking "And at one?" in the same session returns four units higher with verified prior operand binding.
6. The combined source test also processes PDF and YouTube through one Pipeline concurrently on separate authorised lesson IDs. Each graph revision and citation type stays scoped to its source.
7. A same-version request reuses the exact published lesson. A PDF provider failure yields a partial warning manifest. An explicit retry tag can produce a new revision while the existing one remains queryable.

## G. Algorithms and engineering decisions

- Initial PDF bounds are 20 MiB, 20 physical pages and 50,000 native/reconciled characters per page. Rendering caps page pixels at 4,000,000 and bounds scale. Provider regions are capped per page.
- Upright page and crop geometry records source coordinates, offsets and rotation. Logical series selections reuse the figure rectangle rather than guessing a separate physical region.
- Native, OCR and visual claims are separated by provenance and review state. OCR providers cannot approve themselves. Contradictory overlapping text retains source candidates and is excluded from checked calculation.
- Vertex-form equations require the existing restricted parser. The graph retains raw source signs and superscript geometry. Unrecognized forms and ambiguous relationships remain readable or proposed.
- Actual table cells have measured geometry, row/column header links, merged extents and explicit units. Blank cells retain evidence but do not receive a numeric VALUE. Conflicting units are quarantined.
- Explicit exception text is retained as condition evidence. Adjacent continued-caption and proximity matches are proposed and do not automatically imply reviewed cross-page semantics.
- The graph store retains previous revisions and exact typed lessons. An authorised retry is a new revision keyed by a retry tag/version, preserving the prior source evidence and manifest.

## H. Test report

| Suite | Cases | Result |
|---|---:|---|
| test_live_pdf geometry and contract tests | 7 | Passed |
| test_live_pdf public Pipeline and graph tests | 7 | Passed |
| test_live_video* | 10 | Passed |
| test_live_sources | 2 | Passed |
| Full regression | 201 | Passed |

PDF cases include validation and resource bounds, native glyph/object geometry, rotated page render, crop transform, OCR independent review, sign conflicts and duplicate alignment, two-column order, captions and math geometry, vector grid detection, table cells and units, persisted source reuse, actual worksheet comparison and follow-up, image-only OCR without false acceptance, zero versus blank, partial provider failure and explicit retry, continued caption proposals and condition preservation. Cross-source integration exercises concurrent publication through one scoped store and mock voice after actual PDF processing.

## I. Performance report

| Metric | Observation |
|---|---|
| Focused PDF tests | 14 passed in 0.742 s observed locally |
| Two source/voice integration tests | 0.445 s observed locally |
| Complete Phase 5 and 6 regression | 201 passed in 7.848 s observed locally |
| Maximum PDF bytes and pages | 20 MiB, 20 pages by initial configuration |
| Render cap | 4,000,000 RGB pixels, up to approximately 12 MB raw bitmap before crop/overhead |
| Maximum PDF page objects | 10,000 |
| Maximum provider regions | 16 per OCR and figure routing stage per page |
| External provider calls or billed inference | None in tests |
| Live model tokens, OCR/vision latency, peak process memory | Unmeasured |

Local PDFium parsing, geometry grouping and rasterization are the deterministic work. Complex page layout and OCR/vision provider inference are potential bottlenecks. Provider-specific network deadlines are the adapter's responsibility.

## J. Git report

Branch `pipeline`. Author and committer Kaliagargi.

| Commit | Message | Scope |
|---|---|---|
| d2b5af5 | feat(live): accept explicitly authorized lesson IDs for source analysis | Source facade and authorization test |
| 47a558c | feat(live): persist typed source manifests and validate narration schedules | Typed manifest, scoped graph validation and durable reuse |
| b201b19 | feat(pdf): extract reviewed page geometry and publish source-grounded lesson graphs | PDF source functions, graph assembly, 14 focused tests |
| 0df2e96 | test(live): validate concurrent sources and worksheet voice release scenario | Concurrent source and end-to-end voice regression |

The documentation checkpoint follows these Phase 5 and 6 commits. No push was executed. Read-only verification of origin/pipeline observed unchanged hash 8e95fa3e753538683b19662c767a105a5c9e6105.

## K. Limitations and technical debt

Concrete cloud OCR/vision/manual review adapters have not been integrated or exercised. The native parser and layout grouping use deterministic heuristics, so complex layouts, unusual fonts, scanned image labels and arbitrary mathematical syntax need provider interpretation and independent review. Raster crops are bounded and transient in the Python process; the application is responsible for private source/image storage. Continued-caption and arbitrary cross-page semantic relationships are proposed until independently reviewed. The initial equation grammar covers supported vertex-form expressions; broader equations and ambiguous units produce insufficient or readable fallback. Synchronous provider adapters must enforce their own network deadlines. Real live ASR and TTS remain pending.

## L. Run it yourself

```powershell
python -m unittest discover -s tests -p test_live_pdf.py -v
python -m unittest discover -s tests -p test_live_sources.py -v
python -m unittest discover -s tests -v
git status -sb
```

The integration guide shows LivePdfAnalysis, graph storage and the existing live reasoning facade. A native-only Pipeline requires the PDF adapter and an authorised context. Provider and reviewer adapters are injected explicitly for reviewed visual content.

## M. Next phase readiness

The source foundation and first worksheet release scenario passed with local actual PDF extraction and controlled visual/speech adapters. Phase 7 may start unified retrieval and learning features when requested. Real provider verification and Phase 8 broader evaluation remain pending.
