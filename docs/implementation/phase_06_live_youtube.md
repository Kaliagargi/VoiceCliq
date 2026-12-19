# Phase 06 — Live YouTube processing

## A. Executive summary

Phase 6 implements a YouTube-only analysis adapter that checks canonical IDs and public playback permission, plans bounded provider windows, aligns relative timestamps into absolute source time, merges overlapping identical observations, independently reviews visible and spoken facts, classifies narration gaps, and publishes a versioned temporal graph with a reusable lesson manifest.

The application can select reviewed moments even when narration is withheld. Questions use the existing checked reasoner with source intervals and future-state exclusion. The default narration policy pauses the video. Automatic narration requires a separate verified silence adapter and margins on both sides.

Ten focused local tests passed with controlled provider, reviewer and timing adapters. No live YouTube or external model invocation was made. Phase 6 was implemented concurrently with Phase 5. All commits are local on `pipeline`.

The combined Phase 5 and 6 regression passed 201 tests, including concurrent source publication and the actual bundled PDF voice scenario with controlled speech and vision adapters.

## B. Architecture

```mermaid
flowchart TD
    URL[Public YouTube URL] --> ID[Canonical video ID]
    ID --> META[Injected metadata adapter and permission check]
    META --> W[Bounded overlapping windows]
    W --> OBS[Injected multimodal observation adapter]
    OBS --> ALIGN[Absolute time and overlap deduplication]
    ALIGN --> REVIEW[Separate trusted fact review]
    REVIEW --> GAP[Visible versus spoken coverage]
    GAP --> CUE[Pause or on-demand hint]
    SILENCE[Independent silence verifier] --> CUE
    REVIEW --> GRAPH[Scoped timed evidence and visual states]
    CUE --> GRAPH
    GRAPH --> PUBLISH[Atomic manifest and index publication]
    PUBLISH --> FOCUS[Selected moment and frozen source time]
    FOCUS --> REASON[Verified answer with actual timed citations]
```

An accepted observation becomes navigable when its evidence interval has completed within video duration. Distinct, non-overlapping reviewed visual states can link to earlier states using SUPERSEDES. A proposed or disputed fact is retained as evidence with its review state and excluded from grounded answers. A skipped narration can remain an on-demand navigation anchor.

## C. Repository structure

| File | Responsibility |
|---|---|
| pipeline/live/video_records.py | Typed metadata, policy, windows, proposals, review, silence and cue records and ports |
| pipeline/live/video.py | Resolution, planning, observation validation, alignment, review, gap classification and scheduling |
| pipeline/live/video_graph.py | Timeline and graph assembly, versioned analyzer, revision reuse and rollback |
| pipeline/contracts.py, graph/* | Schedule fields, atomic typed lesson persistence and source/evidence validation |
| pipeline/reasoning/grounding.py, intent.py, resolution.py | Selected completed evidence and temporal relationship questions |
| tests/test_live_video_units.py, test_live_video.py | Local unit and public integration tests |

## D. Function implementation catalogue

Functions that invoke injected provider/reviewer interfaces are MOCK_TESTED. The remaining algorithms execute locally with bounded typed data.

### `pipeline.live.video_records` · 37579d4

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `VideoPolicy.__post_init__` | window, overlap and budget settings → validated policy | test_live_video_units | IMPLEMENTED |
| `VideoMetadata.__post_init__` | canonical ID, duration, source version, permission flags → validated metadata | test_live_video_units | IMPLEMENTED |
| `VideoRef.__post_init__` | metadata → validated resolved reference | test_live_video_units | IMPLEMENTED |
| `VideoRef.url` | metadata → canonical watch URL | test_live_video_units | IMPLEMENTED |
| `Window.__post_init__` | start/end → bounded interval | test_live_video_units | IMPLEMENTED |
| `Window.duration_ms` | window end minus start → duration | test_live_video_units | IMPLEMENTED |
| `WindowObservation.__post_init__` | relative interval, track/state, facts and uncertainty → candidate | test_live_video_units | IMPLEMENTED |
| `Observation.__post_init__` | absolute location and candidate fields → estimate-only observation | test_live_video_units | IMPLEMENTED |
| `ReviewedFact.__post_init__` | text/modality/review state → validated fact | test_live_video_units | IMPLEMENTED |
| `GapDecision.__post_init__` | classification/reason/missing → validated gap decision | test_live_video_units | IMPLEMENTED |
| `SilenceInterval.__post_init__` | start/end → verified interval | test_live_video_units | IMPLEMENTED |
| `DescriptionCue.__post_init__` | text/policy/start/duration/gap → safe cue | test_live_video_units | IMPLEMENTED |

### `pipeline.live.video_records` · 37579d4

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `VideoObservationPort.resolve_video` | ID and request → provider metadata | test_live_video_units, test_live_video | MOCK_TESTED |
| `VideoObservationPort.observe_window` | ref/window/request → relative observations | test_live_video_units, test_live_video | MOCK_TESTED |
| `VideoReviewPort.review_fact` | absolute observation/modality/text/request → independent decision | test_live_video_units, test_live_video | MOCK_TESTED |
| `SilenceVerificationPort.verified_silences` | ref/windows/request → independently verified intervals | test_live_video_units, test_live_video | MOCK_TESTED |

### `pipeline.live.video` · 37579d4

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `plan_windows` | ref/policy → bounded overlapping windows | test_live_video_units | IMPLEMENTED |
| `_identity` | observation → deduplication key | test_live_video_units | IMPLEMENTED |
| `align_observations` | windows/candidates/duration → absolute merged intervals | test_live_video_units | IMPLEMENTED |
| `classify_gap` | reviewed visible/spoken facts → classified missing information | test_live_video_units | IMPLEMENTED |
| `schedule_description` | decision/time/policy/silences → optional safe cue | test_live_video_units | IMPLEMENTED |

### `pipeline.live.video` · 37579d4

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `resolve_video` | ID/request/provider → authorised VideoRef | test_live_video_units, test_live_video | MOCK_TESTED |
| `observe_window` | ref/window/request/provider/policy → bounded proposals | test_live_video_units, test_live_video | MOCK_TESTED |
| `review_observation` | candidate/request/separate reviewer → ReviewedFact tuple | test_live_video_units, test_live_video | MOCK_TESTED |

### `pipeline.live.video_graph` · 1bd25c2

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `_coverage` | analysis windows/duration → union fraction | test_live_video | IMPLEMENTED |
| `_context` | observation/reviewed items → earlier overlapping speech of same track | test_live_video | IMPLEMENTED |
| `_available_pauses` | trusted silence/state horizon/previous cue → clipped gaps | test_live_video | IMPLEMENTED |

### `pipeline.live.video_graph` · 1bd25c2

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `build_timeline` | reviewed windows/source/store/build/policy → atomic Lesson/graph | test_live_video | MOCK_TESTED |
| `LiveVideoAnalyzer.__init__` | store/metadata and observation provider/reviewer/policy → live adapter | test_live_video | MOCK_TESTED |
| `LiveVideoAnalyzer.analyze_video` | canonical ID/authorised request/progress → cached or newly published Lesson | test_live_video | MOCK_TESTED |

### `pipeline.reasoning.grounding` · f814395

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `fetch_support` | bound intent/graph → interval-safe support from selected moment | test_reasoning_grounding, test_live_video | IMPLEMENTED |
| `read_source` | bounded bundle/focus → reviewed text and actual interval evidence | test_reasoning_grounding, test_live_video | IMPLEMENTED |

### `pipeline.reasoning.intent` · 893ed82

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `RuleIntentProvider.parse_intent` | explicit temporal question → follow relation candidate | test_reasoning_intent, test_live_video | IMPLEMENTED |

### `pipeline.reasoning.resolution` · 893ed82

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `resolve_entities` | candidate/focus/graph → previous/next direction for SUPERSEDES | test_reasoning_grounding, test_live_video | IMPLEMENTED |

### `pipeline.reasoning.grounding` · 893ed82

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `follow_relation` | bundle/node/predicate/direction → readable state relationship and reviewed citations | test_reasoning_grounding, test_live_video | IMPLEMENTED |

Shared source methods and manifest persistence are recorded in the Phase 5 report and [function registry](../FUNCTION_REGISTRY.md). Those foundations are used by both source types.

## E. Input/output contracts

```python
from pipeline.live.video_graph import LiveVideoAnalyzer
from pipeline.ports import LivePorts
from pipeline import Pipeline

video = LiveVideoAnalyzer(store, observation_adapter, model_version="provider-version",
                          reviewer=trusted_review_adapter, review_version="review-version")
ai = Pipeline.live(config, ctx, LivePorts(pdf_adapter, video, evidence=graph_access,
                   retrieval=graph_access, reasoning=reasoner))
lesson = ai.youtube("https://www.youtube.com/watch?v=AbCdEfGhI_j", lesson_id="video")
```

The ID must appear in the authenticated context's lesson allowlist; the adapter confirms the YouTube ID, public availability, permitted use, duration, version and clipping capability before analysis. The source URL and lesson ID are separate.

A representative controlled observation (relative to the requested window):

```json
{
  "start_ms": 1000,
  "end_ms": 2000,
  "track_id": "board",
  "state_id": "first",
  "visible": ["A blue arrow points left"],
  "spoken": ["The instructor begins"],
  "uncertain": false,
  "relevance": "relevant"
}
```

The trusted reviewer decides each fact independently. Evidence stores absolute intervals, modality and timing_basis=estimate. A moment anchored at 2000 ms can cite that completed interval.

A pause hint has the existing compatible shape:

```json
{
  "start_ms": 2000,
  "policy": "pause_video",
  "gap_end_ms": null,
  "estimated_speech_ms": null
}
```

An independently verified finite gap uses policy verified_silence and includes scheduled start, gap end and estimated speech duration, with explicit margins. The application owns actual playback and timing.

## F. Execution walkthrough

The controlled integration provider supplies a 30,000 ms public video and three separate board observations. The learner opens it through Pipeline.youtube with a pre-authorised lesson ID.

1. Metadata confirms the synthetic ID, public availability and permitted use. The default window covers the 30-second source.
2. The first observation presents a blue arrow pointing left from 1000–2000 ms; the second presents a red arrow pointing right from 4000–5000 ms; the third says the diagram ends at 8000–9000 ms.
3. The observation boundary translates each timestamp once. Independent review accepts the visible/spoken facts.
4. The first and second observations have reviewed visible information absent from reviewed speech and receive pause hints. The third is already explained by speech, so narration is withheld and an on-demand moment remains available.
5. The graph stores five accepted evidence records and two SUPERSEDES links, each with temporal source evidence. The lesson exposes three ordered navigation moments at 2000, 5000 and 9000 ms with one skipped narration record.
6. The learner asks "Read this" at 2000 ms. The verified answer includes the blue arrow and its earlier completed interval. The future red-arrow evidence is excluded. At the second state, asking "What was the previous state?" returns the prior blue arrow with reviewed citations from both intervals.
7. A repeated analysis of the same ID, source version and policy returns the same persisted lesson. No additional observation inference is invoked. Reopening SQLite preserves the same manifest.
8. A malformed later rebuild fails and leaves the previous published revision active; a corrected retry can publish a new revision.

## G. Algorithms and engineering decisions

- The initial policy bounds analysed duration to 360,000 ms, six windows, 60 s per window and 5 s overlap. Overlap contributes to budget; a provider with no clipping support must fit the entire video inside the configured budget.
- Every observed interval is relative to its requested window until alignment. All timestamps from the observation adapter are estimates. Exact state identity requires matching track, state and visible/spoken content with the same uncertainty and relevance flags.
- A separate versioned review adapter promotes source facts. Proposed or disputed visible or spoken coverage results in an unclear narration decision. Matching approved speech uses normalized literal equivalence.
- A separate silence verifier supplies absolute intervals. The scheduler clips gaps to the available state horizon and earlier narration, estimates speech from the configured words per minute, and requires safety margins before and after.
- Graph revisions include provider/version and policy fingerprints, so analysis reuse is explicit. Atomic graph publication and persisted typed manifests share the existing scoped SQLite transaction.
- The selected moment's evidence IDs select complete intervals at or before its pinned time. Temporal traversal cannot include a future anchored state, even if its edge also cites earlier evidence.

## H. Test report

| Suite | Cases | Result |
|---|---:|---|
| test_live_video_units.py | 5 | Passed |
| test_live_video.py | 5 | Passed |
| Combined Phase 5 and 6 regression | 201 | Passed |

Coverage includes public permission and metadata checks, invalid IDs, duration cap, clipping limits, budgeted overlap and absolute alignment, overlap deduplication, independent reviews, uncertain and already-explained speech, sufficient and insufficient verified pauses, actual injected Pipeline entry point, earlier/later answers and temporal relationships, partial coverage, persisted reuse and atomic rollback after a malformed provider result. Shared reasoning, contract and graph tests also exercise completed interval selection and safe narration policy.

## I. Performance report

| Metric | Observation |
|---|---|
| Focused video suite | 10 tests, 0.453 seconds observed locally |
| Complete Phase 5 and 6 regression | 201 tests, 7.848 seconds observed locally |
| Initial configured maximum analysis | 360 s including repeated overlap; default six windows |
| Initial configured maximum source duration | 30 min |
| Initial observation cap | 128 candidates per window, up to 12 visible and 12 spoken facts per observation |
| Provider calls for the 30-second test | One metadata and one observation request on first analysis; subsequent reuse rechecks metadata and adds zero observation calls |
| Live tokens, latency, provider billing and peak process memory | Unmeasured; no external inference |

Real provider window support, timestamp fidelity, speech matching accuracy and provider review latency are integration bottlenecks. The synchronous boundary expects the caller's concrete provider adapter to handle network deadlines.

## J. Git report

Branch `pipeline`. Author and committer Kaliagargi.

| Commit | Message | Scope |
|---|---|---|
| d2b5af5 | feat(live): accept explicitly authorized lesson IDs for source analysis | Both source entry points and authorization test |
| 47a558c | feat(live): persist typed source manifests and validate narration schedules | Lesson, GraphManifest, atomic persistence and contracts |
| f814395 | fix(reasoning): ground video reads in completed selected intervals | Grounding and interval regression |
| 893ed82 | feat(reasoning): resolve previous video states through reviewed temporal links | Intent, binding, explanation and tests |
| 37579d4 | feat(youtube): validate metadata windows observations and narration gaps | Video records and source processing, unit tests |
| 1bd25c2 | feat(youtube): publish reviewed temporal graphs and navigable timelines | Analyzer, temporal graph and integrated tests |

The Phase 5 and 6 documentation checkpoint follows these implementation commits. No push was executed. Read-only remote verification observed unchanged hash `8e95fa3e753538683b19662c767a105a5c9e6105` on origin/pipeline.

## K. Limitations and technical debt

The local adapter requires caller-provided supported YouTube metadata and multimodal providers, independent reviewers and optional silence verification. A concrete cloud provider SDK, live API calls, real video accuracy and real cost remain pending. Gap classification conservatively compares normalized literal facts; it does not establish semantic paraphrase coverage or frame-exact visual transitions. An observation ending at the source boundary is preserved in the graph, but no earlier query anchor is fabricated. A source version is supplied by the provider. Window coverage may be partial by policy. Uploaded/local videos are outside the supported interface.

## L. Run it yourself

```powershell
python -m unittest discover -s tests -p 'test_live_video*.py' -v
python -m unittest discover -s tests -p 'test_reasoning_*.py' -v
python -m unittest discover -s tests -v
git status -sb
```

See the [integration guide](../INTEGRATION_GUIDE.md) for adapter wiring, session scope and playback responsibilities.

## M. Next phase readiness

Phase 6 local and mock tests validate the temporal graph, review boundary and checked question path. Phase 7 unified retrieval and learning intelligence may build over the persisted PDF and YouTube graph revisions. Real multimodal provider integration and broader evaluation remain pending.
