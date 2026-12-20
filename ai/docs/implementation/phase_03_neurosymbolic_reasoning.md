# Phase 03 — Neuro-symbolic reasoning engine

## A. Executive summary

Phase 3 implements a checked reasoning engine over the Phase 2 scoped graph. It validates structured intent candidates from an injected adapter, normalizes explicit spoken numeric parameters, resolves entity mentions against the learner's frozen focus and reviewed graph, validates a restricted symbolic plan, executes exact bounded Decimal operations, and independently recomputes the result and verifies citations. It produces the existing `Answer` contract and integrates it with `Pipeline.ask_detailed` and the legacy live `ask` projection.

The prepared release-gate question now returns four units higher at x=3, with accepted source evidence for both equations and the visual style bindings. Follow-up at x=1 returns four, x=2 returns equality, and x=0 returns sixteen. Tests independently change coefficients and swap style mappings, including live-mode synthetic graph tests with a mocked intent adapter. The default in-process memory keeps successful scoped bindings for five minutes, treats missing/ambiguous input explicitly, and prevents cancelled or failed turns from replacing verified semantics.

Phase 3 adds 63 concrete module-level/class-level functions, modifies three existing functions, and introduces one abstract reasoning-port signature. The full suite passed 148 tests, including all 112 Phase 2 regressions. No external model, provider SDK or new package was invoked. The reasoning engine is working with a deterministic local interpretation adapter and mocked structured model candidates. Real neural interpretation and real live source extraction remain unverified. The user instructed that no commits be pushed; all changes remain local on `pipeline` under Kaliagargi.

## B. Architecture

```mermaid
flowchart TD
    A[Typed question and frozen Focus] --> AUTH[RequestContext and pinned GraphRef]
    AUTH --> S[Authorised graph snapshot]
    S --> G[Bounded glossary]
    G --> P[Injected IntentPort]
    A --> P
    P --> I[Strict candidate schema and explicit x reconciliation]
    I --> R[Entity and follow-up resolution]
    M[Scoped turn memory] --> R
    R --> D{Fully resolved?}
    D -->|No| C[One clarification or insufficient result]
    D -->|Yes| E[Reviewed graph evidence and conditions]
    E --> COMP[Compile allowlisted plan]
    COMP --> VAL[Validate operands, domain, units, budget and support]
    VAL --> EXEC[Exact symbolic execution]
    EXEC --> VERIFY[Revalidate, recompute and verify actual evidence links]
    VERIFY --> AN[Typed Answer and spoken text]
    AN --> M
    AN --> API[Pipeline.ask_detailed and live ask projection]
```

```mermaid
sequenceDiagram
    participant C as Caller
    participant R as ReasoningEngine
    participant G as GraphStore
    participant T as TurnStateStore
    participant I as IntentPort
    participant P as Checked symbolic plan
    C->>R: ask_detailed(Focus, text, session, turn, context)
    R->>G: authorised pinned snapshot
    R->>T: begin_turn (focus and question hash)
    alt Already completed identical turn
        T-->>C: Cached terminal Answer
    else New question
        R->>I: text, bounded glossary and successful memory
        I-->>R: Candidate dictionaries
        R->>R: Validate candidates and bind actual entities
        alt Ambiguous or incomplete
            R->>T: Cache clarification; preserve previous successful memory
        else Supported meaning
            R->>P: fetch_support, compile_plan, validate_plan
            P-->>R: CheckedPlan
            R->>P: execute_plan and verify_answer
            P-->>R: Grounded Answer with actual EvidenceLinks
            R->>T: commit_turn
            T-->>C: Terminal result or cancelled result if invalidated
        end
    end
```

```mermaid
flowchart LR
    A[Untrusted intent candidate] --> V{Valid schema and literal?}
    V -->|No| F[Failed interpretation]
    V -->|Yes| B{Unique reviewed meaning?}
    B -->|No| C[Clarify]
    B -->|Yes| D{Reviewed equations, conditions and units?}
    D -->|No| U[Insufficient evidence]
    D -->|Yes| E[Exact calculation or source-only statement]
    E --> K{Recomputation and citations agree?}
    K -->|No| U
    K -->|Yes| A2[Answered]
    A2 --> CAN{Turn still active?}
    CAN -->|Yes| SAVE[Verified semantics and terminal answer cache]
    CAN -->|No| STOP[Cancelled, preserve preceding memory]
```

`ReasoningEngine` reads authorised published graph snapshots and delegates interpretation through the Phase 1 `IntentPort`. `RuleIntentProvider` is a small deterministic adapter for prepared/local tests. A real provider can replace it without controlling plan execution. `ReasoningPort` is an optional `LivePorts` dependency; `Pipeline` independently checks returned evidence against `EvidenceAccessPort`, including source type, location, accepted state and video focus time. Prepared and live graph modes remain separate. Phase 4 can provide final-only transcript events to this typed question boundary and connect cancellation to its own voice lifecycle.

## C. Repository structure

```text
pipeline/
  reasoning/
    __init__.py     Package boundary
    errors.py       Typed reasoning failures
    rules.py        Bounded Decimal arithmetic, safe vertex-form parser and extrema
    intent.py       Validated intent candidates, number normalization and local rule port
    resolution.py   Glossary, entity/style binding, clarification and follow-up
    grounding.py    Reviewed formula, table, relation, text and explanation support
    plans.py        Allowlisted plan, validated operands, exact execution and verification
    memory.py       Scoped, short-lived turn state, idempotency and cancellation
    engine.py       End-to-end detailed question orchestration
  graph/
    build.py        Added DOMAIN_MIN/MAX and PLOT_MIN/MAX typed predicates
    fixtures.py     Versioned prepared worksheet with reviewed units/plot bounds
  __init__.py       New live ask_detailed and verified legacy live projection
  ports.py          ReasoningPort and optional LivePorts.reasoning dependency
tests/
  test_reasoning_rules.py       Arithmetic, bounds, extrema and restricted syntax
  test_reasoning_intent.py      Closed candidate schema and number clarification
  test_reasoning_resolution.py Entity mentions, style, focus, follow-up slots
  test_reasoning_grounding.py  Formula agreement, reviewed support, table/relations
  test_reasoning_plans.py      Plan compilation, verification and tampered outputs
  test_reasoning_memory.py     Successful memory, replay, expiry and cancellation
  test_reasoning_engine.py     Prepared release gate and synthetic unseen graphs
  test_reasoning_pipeline.py   Live facade, legacy output and citation rejection
  test_graph_build.py          Expanded graph predicate regression
  test_graph_fixture.py        Expanded fixture unit and plot claims
docs/implementation/phase_03_neurosymbolic_reasoning.md
docs/                          Seven updated living documents
README.md                      Updated Python reasoning integration guide
```

The implementation uses Python's standard `decimal`, `re`, dataclasses, hashing, locks and the existing graph code. No dependency changes or model downloads were necessary. Prepared schema 2.0 lesson JSON and default `Pipeline()` still follow their original compatibility path. The Phase 3 graph fixture version is `worksheet-fixture-2` and graph rules `graph-rules-2`; this creates a new prepared graph fingerprint when the additional reviewed unit/plot claims are present. The Phase 2 historical fixture counts remain valid for that prior version.

## D. Function implementation catalogue

All concrete functions listed below are implemented and locally tested. Model interpretation is tested with a deterministic rule adapter and mocked provider responses. Constructors and helper functions that validate input raise the typed failure where indicated. See the [function registry](../FUNCTION_REGISTRY.md) for dependencies and commit mappings, and section J for the complete local commit inventory.

### Exact rules — `pipeline/reasoning/rules.py`

| Function | Input → output and processing | Example, failure and tests | Dependency / performance | Commit |
|---|---|---|---|---|
| `parse_decimal` | str/int/float/Decimal → exact bounded Decimal; ordinary literal syntax, finite/range/scale checks | `"−1.25"` → -1.25; rejects code, NaN, excessive magnitude/precision; test_bounded_decimal_and_format | decimal/re; O(input length) | 5d506c8 |
| `decimal_text` | Decimal → ordinary decimal string, sign/zero and trailing-zero formatting | `-0.000` → `0`; nonfinite/out-of-range rejected; test_bounded_decimal_and_format | decimal; bounded format length | 5d506c8 |
| `parse_vertex_expression` | reviewed vertex-form expression → (a,h,k) Decimal tuple via full-match grammar | `g(x)=5(x−2)²−3` → (5,2,-3); arbitrary source code/unsupported expressions rejected; test_vertex_form_parser_is_restricted | regex/parse_decimal; O(bounded expression length) | 5d506c8 |
| `Quadratic.__post_init__` | coefficients, unit, closed domain and plotted bounds → checked operand | a=0 or reversed ranges rejected; test_quadratic_exact_unseen_coefficients_and_bounds | bounded decimals; O(1) | 5d506c8 |
| `Quantity.__post_init__` | value, unit, trace, plot flag → checked Quantity | result finite, known unit and valid trace; comparison/evaluation tests | decimal_text; O(trace size) | 5d506c8 |
| `evaluate_quadratic` | checked Quadratic + x → Quantity, three calculation steps, outside-plot flag | unseen `a=-2.5,h=-1,k=4.25,x=0.5` → -1.375; out-of-domain rejected; test_quadratic_exact_unseen_coefficients_and_bounds | Decimal 64-digit local context; constant bounded arithmetic | 5d506c8 |
| `compare_values` | two checked quantities and optional unit → signed Comparison | 2−(-2)=4, reversed lower, equal=0; mismatched units rejected; test_comparison_direction_zero_and_unit_validation | exact Decimal, no conversion; O(1) | 5d506c8 |
| `evaluate_extremum` | Quadratic and minimum/maximum/vertex → positions and optional bounded quantity | closed domain [0,4] has tied maxima at 0 and 4; unrestricted upward max unbounded; test_extremum_unbounded_and_closed_domain | evaluate_quadratic; at most 3 evaluations | 5d506c8 |

### Intent interpretation — `pipeline/reasoning/intent.py`

| Function | Input → output and processing | Example, failure and tests | Dependency / performance | Commit |
|---|---|---|---|---|
| `_whole_number` | English words → integer through grouped thousands/hundreds | `one hundred and five` → 105; `one two` rejected; test_math_normalization | bounded dictionary/group recursion | 5a09c4e |
| `normalize_math_number` | explicit spoken/symbolic number → bounded Decimal | `two point zero five` → 2.05, `-one` → -1; ambiguous words rejected; test_math_normalization | parse_decimal, _whole_number; O(words) | 5a09c4e |
| `extract_x` | question → MathParameter with explicit values/ambiguity | `x=0`, `at negative 1.25`, `one or minus one`, `1+2` must clarify; test_extract_x_explicit_zero_negative_and_ambiguity | bounded regex and number normalization | ba56e44 |
| `IntentCandidate.__post_init__` | operation, mentions, x, unit, relation, missing slots, spans → validated candidate | closed operation allowlist, bounded slots; test_provider_cannot_inject_answer_or_unmentioned_entity | typed predicates/decimal rules; O(slots) | 5a09c4e |
| `_occurs` | question, phrase → complete normalized phrase match | prevents unmentioned entity/model-injected value | test_provider_cannot_inject_answer_or_unmentioned_entity; O(text) | 5a09c4e |
| `decode_candidate` | raw dict, source question, independently extracted x → typed IntentCandidate | rejects extra answer/source-code fields; model number disagrees with explicit x=0 → unresolved x; test_conflicting_numeric_provider_proposal_is_clarified | strict field validation and mathematical normalization | 5a09c4e |
| `parse_intent` | question/glossary/memory/context/config/IntentPort → 1–4 unique candidates | timeout typed, unknown schema rejected, no direct answer; test_reasoning_intent | single provider call plus O(bounded candidate data) | 5a09c4e |
| `_find_mentions` | source text and glossary → longest nonoverlapping raw mentions | `solid one`, `this one` retained; test_local_provider_comparison_followup_and_extremum | regex; O(glossary × text length) | 5a09c4e |
| `RuleIntentProvider.parse_intent` | bounded local question → candidate tuple | comparison, follow-up, read, describe, extremum, table, relation and explicit requested unit; unidentified input classified UNKNOWN | test_reasoning_intent/engine; deterministic grammar, no inference | ba56e44 |

### Entity and conversational context resolution — `pipeline/reasoning/resolution.py`

| Function | Input → output and processing | Example and failure/test | Dependency / complexity | Commit |
|---|---|---|---|---|
| `BoundIntent.ready` | bound state → readiness flag | false when missing operand/x or unknown operation; test_followup_keeps_scope_and_pending_operand | O(entity slots) | f1481e2 |
| `build_glossary` | snapshot + Focus → ≤128 visible names/aliases, ≤4,096 chars | selected visual first, future state excluded; test_glossary_selected_style_binding_and_other | graph visibility/scoped nodes; O(records) | f1481e2 |
| `reviewed_relation` | snapshot, edge, focus → reviewed affirmative unconditional relation availability | disputed style cannot bind; test_style_claim_cannot_be_self_approved | evidence status/time, conditions; O(evidence+links) | f1481e2 |
| `_display_choices` | snapshot and tied IDs → labels with parent context | repeated names preserve local parent label; resolution tests | graph node map, O(records+choices) | f1481e2 |
| `_rank_style` | snapshot, focus, style mention → reviewed HAS_STYLE candidates and claim IDs | `solid one` resolves f from accepted graph edge; disputed binding withheld | reviewed_relation/local focus; O(graph) | f1481e2 |
| `_other_curve` | snapshot, focus, relative curve → unique reviewed sibling or ambiguity | other curve in same reviewed HAS_SERIES figure; test_glossary_selected_style_binding_and_other | reviewed graph edges; O(graph) | f1481e2 |
| `resolve_mention` | mention, focus, graph and kind set → best scoped IDs and binding claims | literal labels, deictic selected visual and style resolution; unresolved ties retained | Phase 2 anchors; test_reasoning_resolution | f1481e2 |
| `_table_parent` | node with scoped ancestry → table ancestor or None | row/header/table scoping; test_table_lookup_zero_blank_and_header_unit | parent traversal with visited set; O(ancestors+nodes map) | f1481e2 |
| `resolve_entities` | intent, focus, graph → BoundIntent with ordered operand slots, exact x and issues | explicit x=0 outranks cursor, missing lhs stays missing, unknown x clarified | test_reasoning_resolution; small slot count, scoped lookup | ba56e44 |
| `same_topic` | previous/current Focus → exact revision/item/visual/epoch compatibility | changed selection epoch prevents implicit carry-over; test_followup_keeps_scope_and_pending_operand | O(1) | f1481e2 |
| `resolve_followup` | candidate, current focus, graph and prior bound meaning → updated bound state | `And at one?` preserves operands; fills pending left/right clarification; cross-topic rejected | test_reasoning_resolution/engine; slot-local | f1481e2 |
| `choose_clarification` | unresolved slot/choices → one short question | `Which x value did you mean?`; ordered options or one missing slot | test_reasoning_resolution; O(options) | f1481e2 |

### Evidence support and source-only operations — `pipeline/reasoning/grounding.py`

| Function | Input → output and processing | Example and failure/test | Dependency / complexity | Commit |
|---|---|---|---|---|
| `fetch_support` | ready bound intent, pinned snapshot, caps → EvidenceBundle | includes both operands, rejects missing binding and unresolved domain restrictions; READ uses direct accepted source | test_both_reviewed_quadratics_and_source_bindings; bounded graph traversal | 8feac4a |
| `support_ids` | bundle, chosen claims → ordered accepted evidence IDs | reject mismatched/unaccepted claim or evidence, missing conditions; test_missing_or_conflicting_coefficients_block_arithmetic | indexed in bundle, O(claim links+records) | 8feac4a |
| `_claims` | bundle, subject, predicate → affirmative reviewed edges | used by formula/table operations; test_reasoning_grounding | bounded claim scan | 8feac4a |
| `_single` | bundle, subject, predicate, optional → one claim or explicit unavailable | ambiguous single-valued facts rejected; test_missing_or_conflicting_coefficients_block_arithmetic | _claims; O(claims) | 8feac4a |
| `_unconditional` | chosen claim → known applicable mathematical fact check | unresolved qualifier/condition rejected | domain/reasoning tests; O(qualifiers) | 8feac4a |
| `quadratic_operand` | bundle, entity ID → reviewed formula, coefficients, unit/domain, bindings and evidence | reviewed expression and A/H/K must agree; missing unit or conflict rejected | test_reasoning_grounding/plans; bounded graph lookups + safe regex | 8feac4a |
| `_qualifications` | bundle, claim → rendered condition/qualifier text | condition node and label retained, missing node rejected | table and relation tests; O(condition count) | 8feac4a |
| `follow_relation` | bundle, node, predicate, direction → source-supported labelled options | outgoing DEFINED_BY identifies `g(x)` and original evidence; missing direction support unavailable | test_selected_read_and_supported_graph_relation; O(claims) | 8feac4a |
| `read_source` | bundle and focus/bound → exact accepted readable text | selected dashed description cited at its item; no text unavailable, >2000 chars requires narrower section | test_reasoning_grounding/plans; bounded text scan | 8feac4a |
| `explain_claims` | selected bound entities and support → source-only factual statement | accepted relation/qualifications, no external causes | test_selected_read_and_supported_graph_relation; max 8 claims | 8feac4a |
| `table_lookup` | checked cell or table/row/column IDs → typed source statement | numeric 0 kg distinguished from blank, header units retained, ambiguous cell or conversion refused | test_table_lookup_zero_blank_and_header_unit; scoped bounded claims | 8feac4a |

`quadratic_operand` contains a local `bound` helper to intersect supported lower/upper domain and plot endpoints. `table_lookup` contains a local `in_table` helper to verify parent lineage; both are exercised by grounding and engine tests. `resolve_entities` uses a local `bind` helper that maintains ordered unresolved operand slots.

### Symbolic plan, execution and verification — `pipeline/reasoning/plans.py`

| Function | Input → output and processing | Example and failure/test | Dependency / complexity | Commit |
|---|---|---|---|---|
| `PlanStep.__post_init__` | action, entity IDs, x and references → checked step shape | arbitrary EXECUTE_CODE rejected; test_plan_and_answer_tampering_rejected | fixed allowlist and primitives | 910755f |
| `compile_plan` | ready BoundIntent + scoped bundle → ordered Plan | COMPARE_AT = eval lhs, eval rhs, compare prior steps 0 and 1 | test_comparison_grounded_execution_and_citations; O(supported plan size) | 910755f |
| `_requested_unit` | requested string/actual unit → exact unit compatibility label | generic `units` means unitless only on unitless graph; physical conversion unavailable | test_reasoning_plans; O(1) | 910755f |
| `validate_plan` | Plan, support, max steps → CheckedPlan | recompile exact shape, validate operands, domain, requested units, references; altered plan or budget failure rejected | test_plan_and_answer_tampering_rejected, test_value_extremum_and_read_execution | 910755f |
| `spoken_number` | exact Decimal → spoken numeric text | -2.5 → `negative two point five` | test_value_extremum_and_read_execution; bounded format | 910755f |
| `_text_unit` | unit/magnitude → suffix | singular/plural unitless, physical unit label retained | comparison/value tests; O(1) | 910755f |
| `_spoken_source` | source-only text → basic explicit mathematical signs/grouping | subtraction spoken `minus`, unary negative retained; test_source_math_narration_distinguishes_subtraction_from_negative | bounded regex | 910755f |
| `_value_answer` | reviewed operand/value/x → text and speech | value with outside-plot note when applicable; test_value_extremum_and_read_execution | exact formatting | 910755f |
| `_comparison_answer` | ordered operands, quantities, signed result, x → text/speech | four higher, four lower, equal, both operand results and extrapolation warning | test_reverse_equal_and_extrapolated; bounded format | 910755f |
| `_extremum_answer` | operand + checked Extremum → text/speech | bounded or no finite extremum, tied positions | test_value_extremum_and_read_execution, rule extrema tests | 910755f |
| `execute_plan` | CheckedPlan → AnswerDraft | only fixed operation dispatch, exact trace and actual claim/evidence IDs | test_reasoning_plans and engine; max 12 configured steps | 910755f |
| `verify_answer` | checked plan, draft, support, turn ID → typed Answer | revalidate/recompute exact result and citation set; altered text/trace/citations rejected | test_plan_and_answer_tampering_rejected; O(plan + support) | 910755f |

### Turn state, orchestration and public interface

| Function | Input → output and processing | Example and failures/tests | Dependency / complexity | Commit |
|---|---|---|---|---|
| `cancelled_answer` / memory | turn ID, revision → cancelled Answer | no claims, speech or citations; test_failed_and_cancelled_turns_never_overwrite_success | Answer; O(1) | 9667262 |
| `TurnStateStore.__init__` / memory | TTL, cache limit, clock → bounded in-memory state | defaults 300 s/512 records; test_reasoning_memory | lock, clock | 9667262 |
| `TurnStateStore._prune` / memory | clock value → expired cache/semantics removed | after 301 s old pending/memory gone; test_expiration_scope_and_clarification | O(bounded cache/sessions) | 9667262 |
| `TurnStateStore.begin_turn` / memory | context, focus, turn ID, question → lease or cached answer | same ID and same hash replays; changed input/active conflict rejected | test_successful_memory_and_idempotent_cache | 9667262 |
| `TurnStateStore.commit_turn` / memory | lease, verified terminal Answer, bound → recorded outcome | success updates memory; clarification stores separate pending; failed/cancelled preserve prior | test_reasoning_memory | 9667262 |
| `TurnStateStore.cancel_turn` / memory | context, active ID → cancellation flag | invalidates in-flight turn, late reply cached as cancelled | test_reasoning_memory/engine | 9667262 |
| `ReasoningEngine.__init__` / engine | graph store, intent port, config, optional state → engine | missing compatible dependencies rejected | test_reasoning_engine; O(1) | f70578d |
| `ReasoningEngine.ask_detailed` / engine | Focus/text/session/turn/context → grounded typed Answer | full release gate, unseen coefficients and independent style swaps, provider timeout and ambiguous candidates | test_reasoning_engine; snapshot/intent + bounded plan and verification | f70578d |
| `ReasoningEngine.cancel_turn` / engine | context/session/turn → cancellation bool | wrong session denied, late completion cannot update memory | test_provider_timeout_and_cancel_preserve_successful_memory | f70578d |
| `LivePorts.__post_init__` / ports | optional ReasoningPort → callable dependency validation | missing reasoning port explicit on ask | test_reasoning_pipeline; O(1) | 82332ea |
| `Pipeline.ask_detailed` / facade | live Focus/text/session/turn → verified Answer | requires reasoning and evidence ports before execution, context/turn/revision and accepted evidence links, no future video citation | test_reasoning_pipeline; O(citations) plus adapter | 97846b8 |
| `Pipeline._live_focus` / facade | live lesson/item → pinned focus projection | actual PDF page or video time; no cursor or guessed geometry; invalid item rejected | test_live_focus_and_access_validation; O(items) | 82332ea |
| `Pipeline.ask` / facade | lesson/item/question → compatible answer dict | prepared unchanged; live projects exact citation links with evidence IDs/source revision | test_detailed_live_question_and_legacy_projection and Phase 1 regressions | 82332ea |

`ReasoningPort.ask_detailed` is an abstract hook implemented by `ReasoningEngine` and exercised with mocked reasoning/evidence ports. It is excluded from the concrete count. `ReasoningError`, `InsufficientEvidenceError` and `PlanValidationError` provide typed failure categories; ambiguity is represented explicitly by resolution issues rather than an exception. The previously implemented `build_prepared_worksheet` was modified in `d919941` to add the versioned reviewed unit/plot claims; `relation_rule` accepts the new predicates without changing its function body.

## E. Input/output contracts

`Pipeline.ask_detailed(focus, text, session_id, turn_id) -> Answer` is the live entry point. The injected `ReasoningEngine.ask_detailed` additionally receives the caller's `RequestContext`; it checks the session, allowlist and graph revision mode. The caller must pin the actual item and selection epoch. The source-independent typed plan uses the graph scope, accepted claims and exact Decimal parameters. There is no arbitrary expression or model-controlled code path.

Intent candidate JSON contract:

```json
{
  "operation": "COMPARE_AT",
  "mentions": ["this one", "solid one"],
  "x": null,
  "missing_slots": [],
  "spans": ["this one", "solid one"]
}
```

The candidate's x is absent in the sample. The symbolic resolver reads the pinned cursor x=3, with an explicit utterance taking precedence. `mentions` and `spans` must occur in the question. A provider cannot supply a direct answer or invented graph ID. Optional fields are `unit`, `extremum`, `predicate`, `direction`, `missing_slots`, and `spans` in addition to operation/mentions/x. Executable intent operations are `READ`, `DESCRIBE`, `VALUE_AT`, `COMPARE_AT`, `EXTREMUM`, `TABLE_LOOKUP`, `FOLLOW_EDGE` and `EXPLAIN`. `FOLLOW_UP` and `UNKNOWN` are interpretation-only states.

The compiled operation order for a comparison is:

| Step | Action | Arguments |
|---|---|---|
| 0 | EVALUATE_QUADRATIC | scoped node ID for g; Decimal x=3 |
| 1 | EVALUATE_QUADRATIC | scoped node ID for f; Decimal x=3 |
| 2 | COMPARE_VALUES | results of steps 0 and 1; requested unit if explicit |

Actual prepared-engine output excerpt from the local smoke run:

```json
{
  "status": "answered",
  "answer": "dashed curve g is 4 units higher than solid curve f at x = 3. g = 2, f = -2.",
  "spoken_text": "Four units higher. At x equals three, dashed curve g is at two and solid curve f is at negative two.",
  "uncertain": false,
  "citations": [
    {"evidence_id": "style_f", "location": {"page": 1, "block_id": "p1_curve_1"}},
    {"evidence_id": "equation_g", "location": {"page": 1, "block_id": "p1_text"}},
    {"evidence_id": "style_g", "location": {"page": 1, "block_id": "p1_curve_5"}},
    {"evidence_id": "worksheet_text", "location": {"page": 1, "block_id": "p1_text"}},
    {"evidence_id": "equation_f", "location": {"page": 1, "block_id": "p1_text"}}
  ]
}
```

The full `Answer` also contains the turn ID, pinned revision on the answer and each citation, deterministic derivation strings, and nullable clarification. The excerpt omits those variable revision fields for readability. PDF evidence uses logical anchors with an absent measured bounding box. For live `Pipeline.ask`, citations are projected as locations with `evidence_id` and `source_revision`; no evidence is replaced with the original selection location.

## F. Execution walkthrough

```python
from pipeline.config import PipelineConfig
from pipeline.contracts import Focus, PdfLocation, RequestContext
from pipeline.graph.fixtures import build_prepared_worksheet
from pipeline.graph.store import SQLiteGraphStore
from pipeline.reasoning.engine import ReasoningEngine
from pipeline.reasoning.intent import RuleIntentProvider

context = RequestContext("owner", "session", ("worksheet",), "en", "req")
store = SQLiteGraphStore()
try:
    ref = build_prepared_worksheet(store, context, "worksheet")
    focus = Focus("worksheet", ref.scope.revision, "p1_curve_5",
                  PdfLocation(1, "p1_curve_5"), 0, "curve_5", 3)
    engine = ReasoningEngine(store, RuleIntentProvider(), PipelineConfig())
    first = engine.ask_detailed(focus, "How much higher is this one than the solid one?", "session", "t1", context)
    followup = engine.ask_detailed(focus, "And at one?", "session", "t2", context)
    print(first.answer)
    print(followup.answer)
finally:
    store.close()
```

The authorised revision exists and is explicitly prepared. `begin_turn` records a hash of question/focus and retrieves no previous semantics for this first question. `RuleIntentProvider` proposes `COMPARE_AT`, preserving the actual mention spans. Entity resolution identifies g from the selected visual and f from the accepted `HAS_STYLE` relation. With no explicit x token, x=3 comes from `Focus.cursor_x`. `fetch_support` retrieves reviewed `DEFINED_BY`, expression, A/H/K, unit, plot and style claims; vertex-form parsing verifies each coefficient against the original source expression. The compiled plan evaluates g then f and subtracts the second from the first. `verify_answer` recompiles the plan, revalidates operands, recomputes every step, and checks all required citation IDs in the pinned graph. The answer status is answered; memory stores the resolved operands, operation and x. The follow-up changes x to 1, and leaves both prior operands and the operation bound within the same focus epoch.

## G. Algorithms and engineering decisions

Use Decimal arithmetic with a local precision of 64, literal magnitude limit 1,000,000, input scale at most 12 decimal places, and bounded result magnitude/scale. Ordinary decimal inputs, signed English numbers and the verified quadratic vertex form are supported. The parser accepts reviewed a(x−h)^2+k and optional function label; it rejects arbitrary expressions, exponent code, model-generated Python, and malformed numeric syntax. Coefficient claims and expression text must agree. Closed mathematical domain predicates are separate from plotted-range predicates. Requests outside the mathematical domain fail; extrapolated values outside an accepted recorded range are explicitly identified as algebraic.

An operation plan is compiled by deterministic code rather than a model. For comparison it contains exactly two value operations and one subtraction. The validated plan's step count defaults to 12 maximum; reference indices must point to earlier checked results. Unit labels must agree and physical conversions are unsupported. Unknown conditions or unresolved domain restrictions prevent computation. Extrema use the vertex when inside the domain plus appropriate endpoints; unbounded cases are explicit.

Intent providers receive only bounded glossary, typed question and scoped successful turn memory. Provider candidate fields are closed and unmentioned labels or invented x values are rejected. Explicit X parameters are independently normalized and compared to the proposed value. A disagreement requests clarification. The local rule grammar is an explicit deterministic provider and does not store worksheet answers. A real neural adapter can return the same structured candidate shape; its actual quality remains unmeasured. Answers are deterministic templates or source-only statements, with explicit signs and basic grouping in speech-ready text.

The memory store is short-lived and bounded in-process rather than persisted with the lesson facts. It stores successful bound semantics, optional pending clarification, a question/focus hash and a terminal answer cache (default 512 records and five-minute TTL). Each session permits one active turn. An identical terminal retry returns the cached answer; an in-progress duplicate returns a recoverable state error for later retry. Cancellation invalidates the lease so an answer computed after cancellation cannot replace prior verified state. The exact previous Decimal is retained in bound state; the optional `TurnMemory.last_x` float is only a context hint for intent interpretation. Phase 4 may connect voice session cancellation to this state machine.

## H. Test report

Commands executed from the repository root:

```powershell
python -m unittest discover -s tests -v
python -m compileall -q pipeline tests
```

Actual final regression result:

```text
----------------------------------------------------------------------
Ran 148 tests in 2.171s

OK
```

148 passed, 0 failed, 0 skipped. Subsequent runs after the source-only wording refinement and citation-dependency check also passed all 148 tests; the most recent quiet run took 2.350 seconds. All 112 previous phase tests pass, with two existing graph tests extended to check new predicate and fixture provenance.

| New test module | Count | Coverage |
|---|---:|---|
| test_reasoning_rules.py | 5 | Decimal bounds, safe grammar, unseen coefficients, equal/reverse and extrema |
| test_reasoning_intent.py | 5 | Signed and spoken decimals, explicit zero, ambiguous values, arbitrary candidate rejection |
| test_reasoning_resolution.py | 4 | Scoped style binding, selected/other, missing slots, follow-up and epoch |
| test_reasoning_grounding.py | 4 | Both equations, independent coefficient agreement, disputed restrictions, table blank/zero, relation and explanation |
| test_reasoning_plans.py | 5 | Correct comparison, reversal/equality/extrapolation, operation and trace tampering, source narration |
| test_reasoning_memory.py | 3 | TTL, scope, replay, failures and cancelled late results |
| test_reasoning_engine.py | 6 | Release gate, follow-ups, synthetic changed coefficients and independently swapped styles, cancellation and model ambiguity |
| test_reasoning_pipeline.py | 4 | Live detailed interface and legacy projection, access checks, fabricated/future citations |

36 new tests. Focused test commands were run before each local implementation commit along with the full regression suite. Prepared-mode tests exercise actual local SQLite and PDF parsing; model candidates in the unseen live-mode graph tests are mocks, and the graph is synthetic by design. No real neural provider test, real learner speech, source extraction model, or external evaluation dataset was executed. Real mathematical answer correctness has been tested on deterministic reviewed fixtures, not arbitrary unseen documents from external providers.

## I. Performance report

Single local smoke run with Python 3.13.5 and in-memory SQLite: prepared graph contains 12 nodes, 25 reviewed claims and five evidence records after the additional unit/plot facts. Initial typed comparison took 8.63 ms, follow-up at 1 took 4.61 ms, x=2 equality took 2.79 ms, x=0 comparison took 3.27 ms, and unsupported question took 1.93 ms. Each answered comparison returned five evidence links. These observations include local graph snapshot and deterministic interpretation/reasoning within an already built graph. They are individual runs, not p50/p95, real model latency or voice end-to-end latency. Full tests took 2.171 seconds. No network calls, GPU inference, tokens or billable model usage occurred. Larger-graph timing, memory peak, real neural interpretation accuracy and speech latency remain unmeasured.

## J. Git report

Existing `pipeline` branch Phase 2 tip was `113f381`, local branch 38 commits ahead of the remote Phase 0 tip `8e95fa3`. Phase 3 implementation commits:

| Commit | Message | Files / functions |
|---|---|---|
| d919941 | feat(graph): record reviewed mathematical units and domain bounds | graph/build.py predicates, fixtures.py versioned unit/plot claims, test_graph_build, test_graph_fixture |
| 5d506c8 | feat(reasoning): implement bounded exact quadratic arithmetic and comparisons | reasoning/rules.py, errors.py, test_reasoning_rules |
| 5a09c4e | feat(reasoning): validate constrained intent candidates and mathematical speech | intent.py and test_reasoning_intent |
| f1481e2 | feat(reasoning): resolve scoped entities, focus and conversational follow-ups | resolution.py, local intent follow-up classification, test_reasoning_resolution |
| 8feac4a | feat(reasoning): retrieve reviewed formula, table and relation support | grounding.py, test_reasoning_grounding |
| 910755f | feat(reasoning): compile and verify restricted symbolic plans and grounded answers | plans.py, test_reasoning_plans |
| 9667262 | feat(reasoning): retain scoped verified turn memory and idempotent cancellation | memory.py, test_reasoning_memory |
| f70578d | feat(reasoning): orchestrate grounded questions, clarifications and verified turns | engine.py, test_reasoning_engine |
| 82332ea | feat(pipeline): integrate detailed reasoning and project verified live citations | public Pipeline methods/ports, test_reasoning_pipeline |
| ba56e44 | fix(reasoning): preserve operand slots and explicit decimal or unit requests | intent/resolution fixes, focused tests |
| 74ca995 | fix(reasoning): render reviewed relations and qualifications as clear statements | grounding.py source narratives, typed error cleanup, test_reasoning_grounding |
| 97846b8 | fix(pipeline): require citation access before live reasoning | public ask_detailed dependency check, test_reasoning_pipeline |

All commits use `Kaliagargi <183256171+Kaliagargi@users.noreply.github.com>` as author and committer. The report and living documents are committed as the final documentation unit. Its own commit hash is recorded in the completion summary. The user instructed that all Phase 1–3 changes remain local; no push has been attempted. Remote branch status is checked read-only after the local final commit.

## K. Limitations and technical debt

- Live model interpretation is an injected `IntentPort` rather than a concrete external neural adapter. The deterministic local grammar covers the implemented question patterns and explicit signed English decimals; unrestricted natural language and real provider accuracy remain unverified.
- Mathematical execution initially supports real single-variable quadratics in the reviewed vertex form, exact ordinary decimals within the bounded range, explicit closed interval endpoints and exact matching units. General equations, open domains, arbitrary conditions, symbolic unit conversions and broad causal reasoning remain unsupported. Unknown or disputed restrictions are withheld instead of inferred.
- Source-only explanations render accepted graph facts and source text deterministically. They do not generate outside knowledge. Longer text must be narrowed to a smaller supported section. The speech renderer provides basic explicit mathematical signs/grouping and numeric words; ASR/TTS and full speech accessibility belong to later phases.
- The session cache is process-local, bounded and expires after five minutes by default; restarting the engine loses conversation state. An in-progress duplicate receives a recoverable error and can retry after terminal completion. Actual graph publication remains persistent and separate from turn state.
- The engine supports cancellation of its active reasoning lease and ignores late results, but it cannot forcibly stop a synchronous intent port; the future provider/voice adapter must enforce network deadlines and cancellation itself. Real mic capture, streaming ASR, voice session control and TTS are Phase 4 responsibilities.
- `Pipeline.ask` compatibility has no explicit cursor or selection epoch parameter, so its live projection uses the selected item and zero epoch, and relies on explicit question x or previously scoped follow-up semantics. Use `ask_detailed` with a real frozen Focus for the interactive workflow.
- The current evidence graph is the prepared fixture plus synthetic local tests. Actual PDF and YouTube analysis, authenticated production context issuance, real provider benchmarking and evaluation remain later phases.

## L. Run it yourself

PowerShell from the repository root:

```powershell
Set-Location 'C:\Users\gargi\Downloads\pics\DrishtiAI'
git branch --show-current
python -m unittest discover -s tests -v
python -m unittest discover -s tests -p 'test_reasoning_*.py' -v
python -m unittest discover -s tests -p test_reasoning_engine.py -v
python -m unittest discover -s tests -p test_reasoning_pipeline.py -v
python -m compileall -q pipeline tests
git log --format='%h %an <%ae> %s' 113f381..HEAD
```

Expected: `pipeline`, 148 passing tests, Kaliagargi author on all local commits. Run the Python example in section F through a PowerShell here-string piped to `python -` to reproduce the checked comparison and follow-up. No new package or credential is needed. Consuming a real live source requires a configured `ReasoningEngine(store, intent_adapter, PipelineConfig(mode="live"))`, `LiveGraphAccess(store)` and the explicit source adapters. Provide a typed `Focus` from the application's authenticated current selection.

## M. Next phase readiness

Phase 4 can use the typed `Answer`, `Focus`, `AudioSpec`, and `ReasoningEngine.ask_detailed`, plus the scoped cancellable turn state. Implement audio frame validation, one active voice session, optional endpoint detection, streaming ASR adapter, final-only transcript processing, mathematical speech normalization and speech-ready response rendering before integrating live ASR. Test cancellation during finalization, late events, missing/duplicate sequences, silence, invalid audio, typed fallback and session/selection changes. Real external speech provider credentials and dependency choices must be evaluated in Phase 4. Phase 4 has not started.
