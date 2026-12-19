# Phase 07 — Unified retrieval and learning intelligence

## A. Executive summary

Phase 7 extends the scoped lexical and graph retrieval path with optional semantic relevance scoring. It filters candidate chunks by review state, source revision and video time before calling the injected scorer, then combines lexical and semantic ranks and bounded traversal. Invalid scorer results fall back to lexical retrieval with a diagnostic warning.

The public learning API selects a verified graph concept, generates a deterministic practice prompt with a private versioned rubric, grades exact equivalent numbers or text, handles uncertain finalized speech separately, and returns personalized feedback with verified source citations and a revisit location. Existing contextual question memory and follow-up reasoning are retained.

An explicit source pair binds one PDF and one YouTube focus from the same authorized session. Paired retrieval keeps their graph scopes independent. Paired comparison identifies identical reviewed statements or compares independently checked same-unit quantities. It returns separate citations and excludes future video evidence.

All 216 regression tests passed. This includes 14 dedicated learning tests and one additional hybrid retrieval test. Concrete semantic model, OCR, video and voice provider verification remains pending.

## B. Architecture

```mermaid
flowchart TD
    F[Authorized pinned Focus and query] --> FILTER[Accepted evidence and time eligibility]
    FILTER --> LEX[Lexical relevance and local focus]
    FILTER --> SEM[Optional injected semantic scores]
    LEX --> RANK[Rank bounded chunks]
    SEM --> RANK
    RANK --> GRAPH[Reviewed graph traversal]
    GRAPH --> BUNDLE[Complete evidence bundle]
    F --> SELECT[Learner choice or scoped concept resolution]
    SELECT --> PLAN[Checked source plan and evaluator]
    PLAN --> RUBRIC[Private versioned practice rubric]
    RUBRIC --> PROMPT[Public prompt and source references]
    RESPONSE[Typed answer or final transcript] --> GRADE[Exact rubric evaluation]
    RUBRIC --> GRADE
    GRADE --> MEMORY[Scoped progress and preference state]
    MEMORY --> FEEDBACK[Checked personalized feedback and revisit link]
```

```mermaid
flowchart LR
    P[Explicit PDF focus] --> PAIR[Authorized session pair]
    V[Explicit YouTube focus] --> PAIR
    PAIR --> PDF[PDF scoped retrieval/evaluation]
    PAIR --> VIDEO[Video scoped retrieval/evaluation at pinned time]
    PDF --> RESULT[Separate reviewed readings and comparison]
    VIDEO --> RESULT
```

A pair is an explicit session activity. It does not merge graph identity or grant access to another lesson. Pair comparison uses checked source plans without writing to the existing conversational turn state.

## C. Repository structure

| File | Responsibility |
|---|---|
| pipeline/graph/search.py, access.py | Eligible lexical, optional semantic and graph retrieval; complete chunk budgets; live access |
| pipeline/learning/contracts.py | Public concept, prompt, attempt, feedback, progress and pair records |
| pipeline/learning/state.py | Private rubric, idempotent attempt results, session-scoped progress, preferences and pairs |
| pipeline/learning/practice.py | Checked practice generation, exact response parsing, speech alternatives and grading |
| pipeline/learning/engine.py | Source authorization, concept choice, practice orchestration, feedback and paired reasoning |
| pipeline/ports.py, pipeline/__init__.py | Optional LearningPort and public Pipeline methods, citation checks and prepared compatibility |
| tests/test_learning.py, test_learning_units.py, test_graph_search.py | Integrated and unit verification |

## D. Function implementation catalogue

The learning algorithms execute locally using the existing checked plans and immutable reviewed graphs. Optional semantic provider scores and the public live integration are exercised with controlled adapters. The catalogue below lists inputs, outputs, verification tests and local commits. Additional dependencies and status are in the [function registry](../FUNCTION_REGISTRY.md).

### `pipeline.graph.search` · 23cdc07

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `SemanticScorer.score` | query and authorised candidate chunks → optional relevance scores | test_graph_search, test_learning | MOCK_TESTED |
| `_semantic_scores` | eligible scored chunks and adapter → bounded scores or lexical fallback | test_graph_search, test_learning | MOCK_TESTED |
| `GraphRetriever.__init__` | store and optional scorer → scoped retrieval object | test_graph_search, test_learning | MOCK_TESTED |
| `GraphRetriever.retrieve` | context, ref, query, focus, limits → ranked EvidenceBundle | test_graph_search, test_learning | MOCK_TESTED |

### `pipeline.graph.search` · ec68ac1

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `retrieve` | snapshot/query/focus/constraints/optional scorer → reviewed graph and complete ranked chunks | test_graph_search, test_learning | IMPLEMENTED |

### `pipeline.graph.access` · 23cdc07

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `LiveGraphAccess.__init__` | store and optional score adapter → live graph access | test_graph_access, test_learning | MOCK_TESTED |
| `LiveGraphAccess.retrieve` | focus/query/context → reviewed source evidence | test_graph_access, test_learning | MOCK_TESTED |
| `LiveGraphAccess.retrieve_bundle` | focus/query/context/limits → full bounded EvidenceBundle | test_graph_access, test_learning | MOCK_TESTED |

### `pipeline.learning.contracts` · 822e1e0

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `ConceptSelection.__post_init__` | focus, ID, label, kind → validated concept | test_learning, test_learning_units | IMPLEMENTED |
| `PracticeItem.__post_init__` | versioned prompt, concept, evidence links → public item | test_learning, test_learning_units | IMPLEMENTED |
| `AttemptResult.__post_init__` | attempt identity/status/clarification → checked outcome | test_learning, test_learning_units | IMPLEMENTED |
| `LearningProgress.__post_init__` | concept and result counts → checked progress | test_learning, test_learning_units | IMPLEMENTED |
| `Feedback.__post_init__` | result, explanation, trace and revisit → checked feedback | test_learning, test_learning_units | IMPLEMENTED |
| `SourcePair.__post_init__` | unique ID/distinct PDF and video focuses → explicit pair | test_learning, test_learning_units | IMPLEMENTED |
| `PairedRetrieval.__post_init__` | pair and two revision-scoped bundles → validated retrieval | test_learning, test_learning_units | IMPLEMENTED |
| `SourceReading.__post_init__` | focus/text/citations → separately sourced reading | test_learning, test_learning_units | IMPLEMENTED |
| `PairedComparison.__post_init__` | pair/readings/status/summary → validated comparison | test_learning, test_learning_units | IMPLEMENTED |

### `pipeline.learning.state` · 822e1e0

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `LearningState.__init__` | TTL/capacity/clock → bounded session state | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState._scope` | context → owner/session key | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState._prune` | expired entries → removal | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState._save` | cache/key/value → capacity-bounded entry | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState._require_concept` | context/concept → lesson authorization | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState.save_rubric` | context/private rubric → stored practice version | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState.get_rubric` | context/item/version → private rubric | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState._progress_key` | context/concept → scoped progress identity | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState.save_attempt` | context/result/digest → idempotent result and one progress update | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState.get_attempt` | context/attempt ID → result and private rubric | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState.get_progress` | context/concept → bounded counts and last outcome | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState.set_style` | context/explicit preference → saved style | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState.get_style` | context → explicit or auto style | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState.save_pair` | context/pair → session-scoped explicit pairing | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState.get_pair` | context/pair ID → authorised pair | test_learning_units, test_learning | IMPLEMENTED |
| `LearningState.remove_pair` | context/pair ID → revoked pairing | test_learning_units, test_learning | IMPLEMENTED |

### `pipeline.learning.practice` · 822e1e0

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `_bound` | concept/operation/x → bound deterministic plan meaning | test_learning_units, test_learning | IMPLEMENTED |
| `checked_answer` | bound/snapshot/step budget/turn → checked plan, support and independently verified Answer | test_learning_units, test_learning | IMPLEMENTED |
| `choose_x` | reviewed quadratic/seed/prior x → bounded variant x | test_learning_units, test_learning | IMPLEMENTED |
| `_make_item` | concept/prompt/answer → opaque public PracticeItem | test_learning_units, test_learning | IMPLEMENTED |
| `_quadratic_practice` | concept/reviewed formula/seed/tolerance → numeric private rubric | test_learning_units, test_learning | IMPLEMENTED |
| `create_practice` | concept/snapshot/seed/budget/tolerance → selected rubric type | test_learning_units, test_learning | IMPLEMENTED |
| `_number` | bounded numeric string → exact rational value | test_learning_units, test_learning | IMPLEMENTED |
| `_canonical_response` | learner string/rubric → normalized answer and optional unit | test_learning_units, test_learning | IMPLEMENTED |
| `_transcript_variations` | final transcript → alternate full utterances | test_learning_units, test_learning | IMPLEMENTED |
| `grade_response` | private rubric/typed or final spoken response → correctness or clarification | test_learning_units, test_learning | IMPLEMENTED |

### `pipeline.learning.practice` · 2c76bc7

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `_table_practice` | reviewed cell/headers/unit/tolerance → numeric or text private rubric | test_learning, test_learning_units | IMPLEMENTED |
| `_recall_practice` | checked selected source reading/seed → one-word cloze rubric | test_learning, test_learning_units | IMPLEMENTED |

### `pipeline.learning.engine` · 65d9215

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `select_concept` | snapshot/focus/optional learner choice → scoped graph concept | test_learning | IMPLEMENTED |
| `LearningEngine.__init__` | store/config/state/optional semantic scorer → learning engine | test_learning | IMPLEMENTED |
| `LearningEngine._snapshot` | focus/context → authorised pinned graph snapshot | test_learning | IMPLEMENTED |
| `LearningEngine.select_concept` | focus/context/choice → scoped concept | test_learning | IMPLEMENTED |
| `LearningEngine._validate_concept` | concept/context → verified source scope | test_learning | IMPLEMENTED |
| `LearningEngine.create_practice` | focus/context/seed/tolerance → public prompt and private state | test_learning | IMPLEMENTED |
| `LearningEngine.grade_attempt` | item/version/response/context/attempt ID → checked result | test_learning | IMPLEMENTED |
| `LearningEngine.get_progress` | concept/context → scoped learner progress | test_learning | IMPLEMENTED |
| `LearningEngine.set_explanation_style` | style/context → explicit preference | test_learning | IMPLEMENTED |
| `LearningEngine.explain_feedback` | attempt/context → grounded feedback and revisit link | test_learning | IMPLEMENTED |
| `LearningEngine.pair_sources` | two distinct focuses/context → explicit SourcePair | test_learning | IMPLEMENTED |
| `LearningEngine.unpair_sources` | pair ID/context → revoke pairing | test_learning | IMPLEMENTED |
| `LearningEngine.retrieve_pair` | pair ID/query/context/limits → two independently scoped evidence bundles | test_learning | IMPLEMENTED |
| `LearningEngine._source_reading` | snapshot/focus → checked source excerpt with citations | test_learning | IMPLEMENTED |

### `pipeline.learning.engine` · 2c76bc7

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `LearningEngine.compare_pair` | pair/context/optional x → literal shared facts or checked same-unit difference | test_learning | IMPLEMENTED |

### `pipeline` · 65d9215

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `Pipeline._verify_citations` | focus/citations → independently checked evidence | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline._check_learning_focus` | focus → source authorization | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline._check_learning_concept` | focus/concept → verified scope and time | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.retrieve_detailed` | focus/query/limits → verified EvidenceBundle | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline._verify_bundle` | focus/bundle → actual evidence/provenance and complete graph references checked | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.select_concept` | focus/choice → verified concept | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.create_practice` | focus/choice/seed/tolerance → public practice prompt | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.grade_attempt` | item/version/typed or transcribed response/attempt ID → result | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.explain_feedback` | attempt ID → verified feedback | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.get_learning_progress` | concept → scoped progress | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.set_explanation_style` | style → explicit learner preference | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.pair_sources` | explicit two focuses → registered pair | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.unpair_sources` | pair ID → pair revocation | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.retrieve_pair` | pair ID/query/limits → two verified evidence bundles | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.compare_pair` | pair ID/optional x → verified separate-source comparison | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |
| `Pipeline.practice` | legacy lesson/item → compatible prepared or private-rubric live prompt | test_learning, test_pipeline_live, test_ports | MOCK_TESTED |

### `pipeline` · 2c76bc7

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `Pipeline._learning_port` | live configuration → checked learning dependency | test_learning | IMPLEMENTED |

### `pipeline.ports` · 65d9215

| Function | Input, processing and output | Tests | Status |
|---|---|---|---|
| `LearningPort.select_concept` | focus/context/choice → concept | test_learning, test_ports | MOCK_TESTED |
| `LearningPort.create_practice` | focus/context/options → item | test_learning, test_ports | MOCK_TESTED |
| `LearningPort.grade_attempt` | item/version/response/context/options → attempt | test_learning, test_ports | MOCK_TESTED |
| `LearningPort.explain_feedback` | attempt/context → feedback | test_learning, test_ports | MOCK_TESTED |
| `LearningPort.get_progress` | concept/context → progress | test_learning, test_ports | MOCK_TESTED |
| `LearningPort.set_explanation_style` | style/context → stored preference | test_learning, test_ports | MOCK_TESTED |
| `LearningPort.pair_sources` | two pinned focuses/context → pair | test_learning, test_ports | MOCK_TESTED |
| `LearningPort.unpair_sources` | pair ID/context → revocation | test_learning, test_ports | MOCK_TESTED |
| `LearningPort.compare_pair` | pair ID/context/x → comparison | test_learning, test_ports | MOCK_TESTED |
| `LearningPort.retrieve_pair` | pair ID/query/context/limits → separate bundles | test_learning, test_ports | MOCK_TESTED |
| `LivePorts.__post_init__` | required and optional adapter interfaces → checked dependencies | test_learning, test_ports | MOCK_TESTED |

The lexical path retains existing exact aliases, local selection boost and token matches. Optional semantic scoring receives at most 64 eligible candidates and 32,000 text/heading characters. Scores are finite numbers in [0, 1], keyed by submitted chunk IDs. Unauthorized, disputed, unreviewed, or future-video chunks are excluded before scoring. Scoring affects rank only. Existing reviewed graph traversal and evidence/claim caps still apply. Incomplete chunks are withheld.

Concept selection prioritizes an explicit visible node ID or unambiguous label/alias before the selected item. A different chosen item remains pinned to its authorized revision and can only move to an available video state. Ambiguous local concepts require an explicit choice.

Quadratic practice uses the checked graph-supported equation, arithmetic domain, plotted range and output unit. The seed selects a reproducible supported variation and avoids the focus cursor when alternatives exist. The plan is compiled, validated, executed and independently verified before saving the private rubric. A reviewed unconditional table cell can generate a row/column question with units, while source text can generate a bounded literal cloze prompt using an accepted fact. Unsupported or disputed practice returns insufficient support.

Grading accepts exact decimals, signed English number words, bounded rational notation and ordinary scientific notation. Numerical comparison uses exact rational values and an explicit nonnegative tolerance, default zero. A supplied physical unit must match the rubric, with no unit conversion. The prompt provides the expected unit, so a bare numeric answer uses that unit. Text cloze answers use case/whitespace normalization. Final transcript alternatives are evaluated as alternate complete answers. An unresolved or materially different transcript produces a clarification, with no grade recorded or answer key shown.

LearningState retains bounded private rubric versions, hashed response identity, attempts, concept-level counts, preferences and explicit pairs by owner and session. Replaying the same attempt ID/response returns the prior result; a different response with the same ID is rejected. The default explanation style is automatic, choosing a guided calculation for incorrect or early attempts, and a brief explanation after demonstrated successful practice. A learner's explicit preference takes priority.

## E. Input/output contracts

The application wires the existing reviewed graph store, source adapters and checked reasoner with a learning adapter:

```python
from pipeline import Pipeline
from pipeline.graph.access import LiveGraphAccess
from pipeline.learning.engine import LearningEngine
from pipeline.ports import LivePorts

access = LiveGraphAccess(store, semantic=optional_semantic_scorer)
learning = LearningEngine(store, config, semantic=optional_semantic_scorer)
ai = Pipeline.live(config, ctx, LivePorts(pdf_adapter, video_adapter, evidence=access,
                   retrieval=access, reasoning=reasoner, learning=learning))

bundle = ai.retrieve_detailed(focus, "solid curve")
concept = ai.select_concept(focus, learner_choice="solid curve")
item = ai.create_practice(focus, learner_choice="solid curve", seed=1)
result = ai.grade_attempt(item.item_id, item.version, "4", attempt_id="attempt-1")
feedback = ai.explain_feedback(result.attempt_id)
```

The public PracticeItem includes item_id, version, concept, prompt and reviewed citations. It does not expose the private rubric, expected response, tolerance or calculation. The live legacy practice(lesson, item_id) projects the public practice record and returns None for unsupported practice. The prepared practice dictionary preserves its historical fields.

Example attempt JSON, with caller-defined attempt ID and sample opaque item/version identifiers:

```json
{
  "attempt_id": "attempt-1",
  "item_id": "sample-item",
  "version": "sample-version",
  "status": "clarify",
  "clarification": "I heard different possible answers. Please confirm what you said."
}
```

Feedback includes the typed result, explanation, optional verified derivation, actual EvidenceLinks, revisit Focus and chosen style. A clarification exposes no solution trace or source citations. Graded feedback can reveal the verified correction.

For paired retrieval and comparison:

```python
pair = ai.pair_sources(pdf_focus, video_focus)
paired_bundle = ai.retrieve_pair(pair.pair_id, "equation")
comparison = ai.compare_pair(pair.pair_id)
# If both selections have reviewed quadratic and unit claims:
numeric_comparison = ai.compare_pair(pair.pair_id, x=1)
ai.unpair_sources(pair.pair_id)
```

The pair result carries each independently pinned focus and separately sourced readings/citations. A matched textual statement uses exact Unicode-normalized whitespace with case and mathematical signs preserved. A numeric comparison calls the existing compare_values operation only for independently checked compatible units.

## F. Execution walkthrough

### Checked practice and feedback

The independent synthetic graph contains f(x) = 7(x+1)^2+4 and g(x) = 2(x+1)^2+4. The selected dashed f curve has a frozen cursor at x=1. The seeded practice generator obtains the checked f operand, chooses x=-4 (seed zero), builds the value plan and independently verifies f(-4)=67. The public prompt identifies the curve, x and units. The rubric stores 67 and the verified calculation privately.

A typed response of 67 or an equivalent rational representation is correct with the default exact tolerance. A caller requesting tolerance 0.1 can accept 67.05. A response explicitly in kg for a unitless item is incorrect. A transcript with competing alternatives 67 and 68 yields clarify and no graded progress. The original attempt key cannot be reused with a changed response. A correct early response or a wrong response receives guided feedback under automatic style. An explicit brief preference removes the derivation. Source citations and the pinned revisit location remain available for graded feedback.

The table test creates a reviewed two-column mass table with a merged header. A data cell containing zero kg has a verified row/column prompt, and zero is graded correctly. A blank cell does not become a numeric zero. A video recall question uses only a reviewed completed visual-state sentence.

### Explicit cross-source comparison

The actual bundled PDF's native extraction yields f(x) = (x - 2)^2 - 3. A controlled YouTube observation reports exactly that text in a reviewed interval ending at 500 ms. Pairing the selected PDF equation and completed video moment finds the identical reviewed line. Both citation sets retain their own lesson revision and physical page or time interval. Retrieval at 500 ms excludes the later red-arrow observation.

A separate synthetic video graph contains a reviewed v(x) = 3(x+1)^2+4 with unitless output. At x=1, the PDF quantity is 32 and the video quantity is 16. The checked result is 16 units higher with independent source citations. Changing the video unit to kg causes an insufficient comparison rather than an invented conversion.

## G. Algorithms and engineering decisions

- Semantic ranking is an optional bounded scoring port, never an approval mechanism. The lexical path continues when no scorer is configured or scoring fails.
- PDF and video question answering reuse the existing reasoning engine, accepted evidence review, exact symbolic plan validation and video time constraints. Contextual question memory still retains only scoped successful semantics.
- Source comparison is explicit per pair and per frozen revision. Numeric comparison requires both sources to supply reviewed quadratic operands and matching units. Literal text comparison establishes shared wording only.
- A practice rubric is private in session memory, with opaque unique item and version values. The public item exposes only prompt, concept and source references.
- Numeric grading uses exact rational comparison rather than floating-point equality. Tolerance is explicit. Unit symbols remain case-sensitive and incompatible units are not converted.
- Spoken ambiguity is evaluated using complete alternatives, including uncertain offsets. The difference between an incorrect typed/clear answer and an uncertain transcript controls whether learning progress is updated.
- Learning state has a default 30-minute TTL and capacity 256 per state cache. The attempt cache refuses further new attempts when full until prior entries expire, preserving replay correctness. State is memory-only and scoped to owner, session, lesson, revision and concept as appropriate.
- Feedback includes the verified source explanation and optional derivation. Explicit learner style overrides automatic guidance. No raw learner response is persisted in educational graph or learning state.

## H. Test report

| Suite | Added cases | Result |
|---|---:|---|
| test_graph_search.py | 1 | Passed |
| test_learning_units.py | 4 | Passed |
| test_learning.py | 10 | Passed |
| Previous Phase 6 full suite | 201 | Passed |
| Total regression | 216 | Passed |

Focused learning tests verify explicit concept preference, private prompt serialization, reproducible checked numeric variations, exact equivalent numeric and fractional responses, tolerance, explicit wrong units, duplicate attempt IDs under concurrent retry, ambiguous and equivalent transcript alternatives, clarification without grade or answer disclosure, guided/brief preference, source revisit citations, scope/revision and deletion isolation, TTL, disputed coefficient rejection, source pairing/revocation and separate timestamped retrieval, reviewed table zero and blank handling, video cloze, paired same-unit numeric comparison and incompatible units, and rejection of mismatched retrieval evidence. Tests use actual bundled PDF extraction and controlled video/semantic adapters where applicable.

The full test run passed 216 tests in 8.098 seconds on local Python 3.13. No external AI provider was invoked.

## I. Performance report

| Metric | Value |
|---|---|
| Complete regression elapsed | 8.098 s observed |
| Focused learning suite | 14 cases, 0.496 s observed |
| Semantic candidate budget | 64 chunks, 32,000 retained text/heading characters per request |
| Default retrieval graph limits | depth 2, 40 nodes, 80 claims, 160 evidence records, 8 chunks |
| Default private learning state | 256 entries per cache, 30-minute expiry |
| External provider calls and billed inference | Zero in local validation |
| Live semantic accuracy, latency, model tokens, inference cost, peak memory | Unmeasured |

Ranking and lexically scoring a scoped snapshot are local work. Optional external semantic scoring and actual intent interpretation latency depend on configured adapters. Practice uses reviewed deterministic symbolic evaluation and does not call an inference provider to calculate its rubric.

## J. Git report

Branch pipeline. Author and committer Kaliagargi.

| Commit | Message | Scope |
|---|---|---|
| 23cdc07 | feat(retrieval): rerank authorized evidence with optional scoped semantic scoring | Graph search/access and regression |
| ec68ac1 | fix(retrieval): retain only complete supported chunks within graph budgets | Complete chunk limits and eligible scorer tests |
| 822e1e0 | feat(learning): generate private checked rubrics and evaluate scoped attempts | Learning records, private state, checked practice and unit tests |
| 65d9215 | feat(learning): expose concept practice feedback and paired source comparison | Learning engine, public facade, ports and integration tests |
| 2c76bc7 | fix(learning): preserve exact paired statements and validate practice prompts | Case-preserving pair comparison, prompt rules and retrieval evidence regression |

The documentation checkpoint follows these code commits. No push was executed. Read-only remote verification observed unchanged hash 8e95fa3e753538683b19662c767a105a5c9e6105 on origin/pipeline.

## K. Limitations and technical debt

The optional semantic relevance adapter is a contract with mock scores, with no real embedding/index provider or measured semantic quality. The initial fallback is lexical and graph retrieval. Real PDF OCR/vision, YouTube video/review, ASR/TTS and neural intent accuracy remain pending from earlier phases. The paired comparison covers literal matching and compatible checked quadratic quantities. It does not infer document equivalence from similar wording or supply unsupported numerical claims from an unstructured video. Initial practice supports reviewed quadratic values, unambiguous reviewed table cells and literal source recall. Recall grading does not assess free-form paraphrases. Private activity state and learning preferences expire in process and are not restored across restart. The application owns persistent learner identity/storage and provider configuration if required later.

## L. Run it yourself

```powershell
python -m unittest discover -s tests -p 'test_graph_search.py' -v
python -m unittest discover -s tests -p 'test_learning*.py' -v
python -m unittest discover -s tests -v
git status -sb
```

See the [integration guide](../INTEGRATION_GUIDE.md#phase-7-learning-and-paired-source-integration) for source, retrieval and learning adapter wiring.

## M. Next phase readiness

Phase 7 local and controlled-adapter release tests passed. The explicit evaluation work of Phase 8 can measure unseen extraction, semantic relevance, grounding accuracy, provider latency, memory, cost and failure recovery when authorized. Real providers are not claimed verified. No Phase 8 implementation has started.
