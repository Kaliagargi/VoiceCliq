# Phase 00 — Repository audit

## A. Executive summary

The existing Python package is a functional prepared-mode demonstration with a small amount of real local PDF parsing. All six existing regression tests passed. Live extraction, evidence storage, general reasoning, speech, retrieval, and evaluation remain to be implemented. The first live release should use the existing worksheet to validate a grounded two-curve comparison, follow-up at a new x value, and a cancellable voice turn before integrating fresh documents or videos.

Audit scope: the complete `DrishtiAI_Live_Pipeline.md` v1 design, the extracted project represented in `DRISHTIAI_Only.zip`, and the tracked files at `afdf1300eec5695d805ecbf4c8b7c0253370098d`. The current Git repository is `vedshreepund/DrishtiAI`; the delivered implementation branch is `pipeline`. Its remote tip was independently verified over SSH. The design header and README reference historical branch names (`feat/live-ai`, `demo/ai-only`, and `9f32f13`); the verified repository and requested branch take precedence.

## B. Architecture

Current component architecture:

```mermaid
flowchart TD
    CLI[CLI] --> P[Pipeline public API]
    APP[Python consumer] --> P
    P --> W[worker.run]
    W --> D[worker.document]
    W --> T[worker.timeline]
    D --> PDF[sources.extract_pdf]
    PDF --> LIB[pypdfium2]
    D --> PROVIDER[Provider protocol]
    T --> PROVIDER
    P --> PROVIDER
    PROVIDER --> PREP[Prepared]
    PREP --> FIX[JSON fixtures and example PDF]
    W --> LESSON[Schema 2.0 lesson dictionary]
    P --> RESULT[Ask and practice dictionaries]
```

Current call sequence and failure behavior:

```mermaid
sequenceDiagram
    participant C as Consumer
    participant P as Pipeline
    participant W as Worker
    participant S as Source parser
    participant M as Prepared provider
    C->>P: pdf(path or bytes)
    P->>W: run(uid, pdf, bytes, provider, progress)
    W->>S: extract_pdf(bytes)
    alt Malformed PDF or exceeded limits
        S-->>C: ValueError
    else Valid native text
        S-->>W: pages
        W->>M: inspect_page(bytes, page)
        M-->>W: matching fixture blocks or empty list
        W->>W: attach visuals and validate references
        W-->>C: lesson dictionary
        C->>P: ask(lesson, item_id, question)
        P->>P: _resolve selection
        P->>M: tutor(lesson, item, question)
        M-->>P: string or None
        P-->>C: answer, uncertain, citations
    end
```

Target data flow, implemented in dependency order:

```mermaid
flowchart LR
    S[PDF or YouTube] --> A[Source analysis and citations]
    A --> V[Validate evidence and claims]
    V --> G[Scoped revision graph and index]
    F[Frozen learner focus] --> I[Interpret intent]
    Q[Typed question] --> I
    AUD[Sequenced PCM] --> ASR[Final transcript]
    ASR --> I
    I --> R[Resolve and retrieve]
    G --> R
    R --> P[Compile and validate symbolic plan]
    P --> E[Execute and verify]
    E --> AN[Grounded text and speech]
    R --> CL[Clarification or insufficient evidence]
    P --> CL
```

The source worker currently invokes provider methods directly and trusts loose dictionaries. `run` tests only item ID uniqueness and visual references. The live boundary needs separately injectable ports, typed validation and explicit failures. Processing a question must use a pinned published revision without rebuilding the source. Device capture, UI, authentication, transport and deployment remain the application engineer's responsibility.

## C. Repository structure

```text
.gitattributes                 PDF binary handling
.gitignore                     caches, virtual environment, .env and handoff
README.md                      prepared-mode commands and provider substitution
requirements.txt               pypdfium2 pinned to 5.6.0
contracts/
  pdf.json                     seed visual parameters from historical demo
  youtube.json                 seed video visual parameters
  runtime_pdf.json             expected output for the bundled worksheet
  runtime_youtube.json         expected output for the prepared video
examples/
  build.py                     optional ReportLab worksheet generator
  curves.pdf                   one-page regression worksheet
pipeline/
  __init__.py                  public API and focus resolution
  __main__.py                  CLI and JSON output
  sources.py                   YouTube ID parsing and native PDF extraction
  providers.py                 protocol and prepared inference
  worker.py                    source dispatch and lesson assembly
tests/test_pipeline.py         six deterministic regression tests
docs/                          new Phase 00 documentation
  implementation/phase_00_audit.md
  IMPLEMENTATION_STATUS.md
  FUNCTION_REGISTRY.md
  ARCHITECTURE.md
  DATA_CONTRACTS.md
  TESTING.md
  DECISIONS.md
  INTEGRATION_GUIDE.md
```

The supplied ZIP has the same source and fixture paths as the repository; no extraction into the working tree was necessary. No application source, fixtures or dependencies were changed during Phase 00. Python 3.13.5 and pypdfium2 5.6.0 were available locally; README requires Python 3.11+. ReportLab is optional for regenerating the worksheet and is not a runtime requirement. There are no registered model SDK or database dependencies, API keys, live adapters or CI configuration in the tracked baseline. No new dependency is required for this audit.

## D. Function implementation catalogue

The following matrix inventories production entry points and their actual behavior. Future functions are listed individually in [the function registry](../FUNCTION_REGISTRY.md), including dependencies, contracts, and planned tests. All baseline functions below belong to the audited commit `afdf130`; the phase adds documentation only.

| Function / file | Current status and algorithm | Input → output | Required changes / phase | Dependencies and test strategy |
|---|---|---|---|---|
| `Pipeline.__init__` / `__init__.py` | Select injected provider or Prepared and progress callback | optional provider, callback → instance | Explicit config, typed ports, mode / 1 | Provider, `get_provider`; injection, defaults, callback failures |
| `Pipeline.youtube` / `__init__.py` | Parse ID, allocate random UUID, dispatch | URL → lesson dict | Preserve signature; route explicit live mode / 1, 6 | `video_id`, `run`; accepted and rejected URL, live failure |
| `Pipeline.pdf` / `__init__.py` | Read bytes or bounded file, allocate UUID, dispatch | path or bytes → lesson dict | Typed mode and revision, explicit file errors / 1, 5 | `LIMIT`, `run`; path/bytes, size, malformed PDF |
| `Pipeline._resolve` / `__init__.py` | Linear ID lookup and page/time selection | lesson, item ID → item, location | Validate pinned focus, duplicate IDs and access / 1, 2 | `items`; missing, mismatched revisions, x=0 |
| `Pipeline.ask` / `__init__.py` | Resolve then call prepared tutor; attach selection location | lesson, item ID, question → answer/uncertain/citations | Detailed live answer projection / 3, 7 | `_resolve`, tutor; unchanged demo, multi-evidence answer |
| `Pipeline.practice` / `__init__.py` | Resolve then wrap prompt/key with location | lesson, item ID → dict or None | Evidence-backed variation and private rubric / 7 | `_resolve`, provider; unavailable prompt and computed key |
| `video_id` / `sources.py` | Exact HTTPS host matching; regex 11-character ID | URL → ID or ValueError | Keep exact host validation, add canonical metadata later / 6 | `urllib.parse`, regex; watch/Shorts/embed, spoof, multiple IDs |
| `extract_pdf` / `sources.py` | Signature/size/page/text caps; PDFium lock; extract text per page | bytes → list of page/text dicts | Preserve demo, implement geometrical live extraction / 5 | pypdfium2; native, unencrypted, invalid, rotated and scanned |
| `fixture` / `providers.py` | Read JSON from local `contracts` directory | fixture name → dict | Keep as prepared-only; typed fixtures and trusted file name / 1 | JSON/Path; invalid fixture, schema validation |
| `Provider.observe` / `providers.py` | Protocol method; Prepared supports one ID | ID → observation list | Separate live video port and validation / 1, 6 | Prepared; dummy injection, malformed observation |
| `Provider.describe` / `providers.py` | Protocol method; Prepared topic templates | observation → decision dict | Structured visual evidence and timing provenance / 6 | Fixture, Prepared; skip, describe, uncertainty |
| `Provider.inspect_page` / `providers.py` | Protocol method; Prepared checks exact sample bytes | bytes, page → figure blocks | Split geometry/OCR/vision ports / 5 | Bundled PDF and fixture; modified bytes, scanned page |
| `Provider.tutor` / `providers.py` | Protocol method; Prepared fixed question strings | lesson, item, question → str or None | Keep prepared method, introduce grounded answer / 3 | Prepared; supported vs unknown, unseen coefficients |
| `Provider.practice` / `providers.py` | Protocol method; Prepared returns fixed prompt/answer | lesson, item → tuple or None | Separate concept and rubric generation / 7 | Prepared; missing visual, unseen concept |
| `get_provider` / `providers.py` | Constructs Prepared | no args → Provider | Keep default for compatibility; explicit live construction / 1 | Prepared; default mode and missing-port error |
| `attach` / `worker.py` | Pop inline visual, require verified flag, first ID wins | record, visual map, source key/id → in-place updates | Validate conflicts, preserve all mentions, trusted review / 1, 2 | provider record; duplicate ID, conflicting geometry, disputed claim |
| `timeline` / `worker.py` | Sort observations, skip or narrate, timestamp check, assemble pause cues | video ID, provider, stage → timeline payload | Typed duration, validate before sort/skip, timing provenance / 6 | observe/describe/attach; duplicate and invalid times, provider timeout |
| `document` / `worker.py` | Extract page text, append prepared figures or OCR notice | bytes, provider, stage → document payload | Layout, region extraction and evidence assembly / 5 | extract_pdf/inspect_page/attach; partial pages and scan routing |
| `items` / `worker.py` | Flatten PDF blocks or return moments | lesson → list of items | Retain behavior after typed serialization / 1 | source type and shape; both sources, invalid shape |
| `run` / `worker.py` | Dispatch, label metadata, check unique item and visual references | uid, kind, source, provider, stage → lesson dict | Validate full schema, graph atomicity, errors and versions / 1, 2 | document/timeline/items; invalid source, malformed provider and retries |
| `main` / `__main__.py` | Parse argparse, route source, write UTF-8 JSON or exclusive output | command args → output/exit | Preserve output and expose explicit live configuration / 1, 9 | Pipeline, argparse, JSON; exit codes, stderr, existing output |

`examples/build.py` is executable top-level worksheet generation with two small loops over x/y labels and curve parameters. It has no callable library API. Preserve the bundled PDF for deterministic regressions. Existing test methods are described in section H.

## E. Input/output contracts

Existing contract: schema `2.0`, analysis version `pipeline-1`, language `en`, mode from provider, random lesson ID, source type, visuals, and PDF pages or video moments/skipped decisions. This is a JSON example of the actual output for the prepared vertex question:

```json
{
  "answer": "At x equals two, the lowest y value is negative three.",
  "uncertain": false,
  "citations": [{"page": 1, "block_id": "p1_curve_5"}]
}
```

The original seed `pdf.json` includes a 16-page historical lesson with only page 9 represented. It is used for visual parameters, while `runtime_pdf.json` represents the actual one-page bundled worksheet. Runtime JSON files are examples and exact regression targets with only the random lesson ID normalized; they are not formal validators. See [data contracts](../DATA_CONTRACTS.md) for the proposed 2.1 extension and missing contract checks.

## F. Execution walkthrough

```python
from pipeline import Pipeline

ai = Pipeline(progress=print)
lesson = ai.pdf("examples/curves.pdf")
print([b["id"] for b in lesson["pages"][0]["blocks"]])
print(ai.ask(lesson, "p1_curve_5", "vertex"))
print(ai.ask(lesson, "p1_curve_5", "How much higher is this one than the solid one?"))
```

Observed stages: `extract_native_text`, `inspect_figures_and_scans`, `validate_lesson`. The bounded read contains a PDF signature, and PDFium returns the text layer of physical page 1. Prepared compares the bytes with the bundled example and attaches the two fixture visuals. Worker emits three blocks: `p1_text`, `p1_curve_1`, `p1_curve_5`. The vertex question produces the answer in section E. The comparison question produces `{'answer': None, 'uncertain': True, 'citations': []}`. This confirms the release gate needs actual focus binding, both operands, deterministic execution and citations. An unfamiliar YouTube ID returns an empty prepared timeline with a notice; no video is fetched.

For the planned first release, bind dashed curve g and solid curve f at x=3, derive g(3)=2 and f(3)=-2 from their graph evidence, then compute 4. At x=2 the difference is zero. At x=1 the difference is 4. The design also requires changed coefficients, direction and style mappings to be evaluated using evidence. These calculations were reviewed as target examples, not executed by the present engine.

## G. Algorithms and engineering decisions

Native extraction is linear in the text and pages processed, bounded by existing 20 MiB input, 20 pages and 50,000 characters per page. A process-wide lock serializes PDFium access. Timeline sorting is O(n log n). Worker ID checks and map insertions are O(n) expected; `_resolve` scans items (and PDF pages) on each turn. Prepared question matching is a fixed membership lookup after lowercasing; there is no expression evaluator. The existing fixture byte match performs a file read per inspected page.

Retain the demo paths and public API for regression, introduce validated records before live providers, and build a scoped SQLite graph with atomic revision publication. For the first reasoning milestone, a bounded typed operation plan and decimal or rational arithmetic can handle quadratic comparisons without a GPU or unrestricted code execution. Retain the raw evidence and disputed alternatives. Compare provider candidates against the actual Windows 11 / RTX 2050 4 GB environment before downloads. SQLite and standard-library symbolic operations have no GPU requirement. Provider limits, pricing, licensing, retention and availability must be verified before selecting cloud adapters. See [engineering decisions](../DECISIONS.md).

## H. Test report

Command: `python -m unittest discover -s tests -v` from the repository root. Python 3.13.5, pypdfium2 5.6.0. Actual output:

```text
test_contracts (test_pipeline.WorkerTests.test_contracts) ... ok
test_invalid (test_pipeline.WorkerTests.test_invalid) ... ok
test_pdf (test_pipeline.WorkerTests.test_pdf) ... ok
test_swap (test_pipeline.WorkerTests.test_swap) ... ok
test_unknown_sources (test_pipeline.WorkerTests.test_unknown_sources) ... ok
test_video (test_pipeline.WorkerTests.test_video) ... ok

----------------------------------------------------------------------
Ran 6 tests in 0.185s

OK
```

Six passed, zero failed, zero skipped. `test_contracts`: exact prepared output for both sources. `test_invalid`: malformed PDF and spoofed YouTube host. `test_pdf`: bytes input and prepared practice. `test_swap`: local replacement Provider, not live inference. `test_unknown_sources`: empty video and changed PDF bytes. `test_video`: progress, citation, unsupported question, and invalid selection. Additional manual smoke checks exercised the CLI, unknown YouTube and the first-release comparison query. No live API test, model evaluation, speech integration, graph test or accessibility user study exists yet. The design mentions `check_contract.py` and a companion graph JSON; neither is present in the repository or supplied ZIP. The release plan remains gated pending those contract fixtures or equivalent validated fixtures.

## I. Performance report

Observed local test suite duration: 0.185 seconds for six tests. This is aggregate prepared-mode test execution, with a real local PDF extraction and no remote call. Existing caps are code constants. No reliable p50/p95 turn or ingestion latency, retrieval quality, peak process memory, tokens, cost, cancellation delay or live provider inference count has been measured. The design's 200 ms local cue, five-second post-speech answer and 960,000-byte 30-second audio budget are targets/derived constraints. Future measurements must record environment, sample size, cold versus warm state, provider versions, errors and individual stages.

## J. Git report

Initial clean checkout was `main` at `afdf130`; switched to the existing `pipeline`, with matching remote tip and no diverging local commits. Live remote branch inventory at audit:

| Branch | Remote tip |
|---|---|
| `main` | `afdf1300eec5695d805ecbf4c8b7c0253370098d` |
| `pipeline` | `afdf1300eec5695d805ecbf4c8b7c0253370098d` |
| `codex/pipeline` | `2ca7327045c914389034cf4e711865879a8e55c2` |

All five commits reachable from the audited pipeline tip have author and committer `Kaliagargi <183256171+Kaliagargi@users.noreply.github.com>`. The effective local author and committer match. Baseline commit history:

| Commit | Description |
|---|---|
| `586190c` | Initialize Drishti AI project |
| `b4fbc08` | Add lesson data and runtime contracts |
| `59f6789` | Implement source parsing and prepared AI provider |
| `ab0f1e0` | Implement lesson worker and pipeline CLI |
| `afdf130` | Add PDF example and pipeline regression tests |

Phase 00 deliverable is a single documentation commit containing this report and the seven living documents. The commit cannot embed its own final hash or push receipt. Review the commit containing this report and compare `git rev-parse HEAD` against `git ls-remote origin refs/heads/pipeline` for authoritative publication confirmation; the completion message will include that observed result.

## K. Limitations and technical debt

| Priority | Source-based finding | Consequence / resolution |
|---|---|---|
| High | `attach` trusts `review_status=verified` and silently retains first duplicate visual ID | Conflicting or model-approved evidence can leak into answers. Separate candidate from independently approved claim and preserve all mentions. |
| High | `_resolve` attaches the selected location for every answer | Cannot prove two-operand comparisons or arbitrary factual answers. Return actual supporting evidence from the reasoning trace. |
| High | No typed contracts, revision, owner-scoped graph, access interface or retention controls | Validate types and scope before reads and publication. |
| High | Prepared tutor is fixed to the bundled exercise regardless of injected content if subclass uses inherited tutor | Separate compatibility prepared execution from explicit live execution; fail closed on missing live ports. |
| High | PDF worker combines entire page text into one block; OCR notice only when no blocks | Missing diagram text and geometry; introduce region-level routing including mixed pages, reading order and source coordinates. |
| High | Timeline sorts before timestamp type validation and skips without time validation; duration unknown | Reject malformed observations before sorting; explicit bounds and timing provenance. |
| Medium | `record.pop` mutates provider output and deduplication discards later references | Clone or operate on validated owned records and maintain evidence mentions. |
| Medium | `run` checks limited references and no complete structural invariants | Enforce type, bounds, source scope, unique IDs, count, state and schema version. |
| Medium | Missing exception taxonomy, cancellation semantics, structured logging and retries | Design failure types, telemetry without raw source/question/audio and idempotent operations. |
| Medium | Historical README/product labels and seed fixture layout differ from runtime | Correct docs and product naming with deliberate compatibility tests during Phase 1. |
| Medium | The PDF signature accepts exactly the configured size although the error says under 20 MB | Document 20 MiB inclusive or adjust message in validation work. |
| Medium | PDFium lock serializes local extraction; all-or-nothing failure | Preserve locking safety; report partial-page failures in live mode and benchmark. |

There is no production-readiness or learner-benefit claim. Design clarifications: the dashed curve anchors represent logical fixture selections, not measured boxes; avoid guessed citations. The design header suggests an obsolete branch, and its companion checker is absent. An optional source crop, formula normalization, timestamp precision and consent/retention rules require concrete testable contracts before live integration.

## L. Run it yourself

Windows PowerShell from the audited checkout:

```powershell
Set-Location 'C:\Users\gargi\Downloads\pics\DrishtiAI'
git switch pipeline
python --version
python -m pip show pypdfium2
python -m unittest discover -s tests -v
python -m pipeline pdf examples/curves.pdf --verbose
python -m pipeline youtube 'https://youtu.be/OU3XJsNX6HI' --verbose
git log -1 --format='%h %an <%ae> %s'
git ls-remote origin refs/heads/pipeline
```

Expected: six baseline tests pass, PDF JSON contains three blocks and two visuals, video JSON contains three moments and one skipped observation. Progress goes to stderr. Runtime requires no credentials for prepared mode. On a fresh Python environment, install the pinned `requirements.txt` after reviewing the dependency; the current environment already has it. CLI `--out` requires a new file path and will reject an existing file.

## M. Next phase readiness

Phase 1 should define versioned config/constants, typed records and validators, explicit demo/live constructors, provider ports, exception taxonomy, progress and logging; preserve the existing exact baseline. Implement and test one responsibility per commit, with phase report and living docs. Phase 2 should start from a prepared scoped graph fixture matching the worksheet, with no dependency on live extraction. The remaining phases are recorded in [implementation status](../IMPLEMENTATION_STATUS.md). No Phase 1 implementation started during the audit.
