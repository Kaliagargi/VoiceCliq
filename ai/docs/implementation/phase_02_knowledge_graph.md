# Phase 02 — Knowledge graph foundation

## A. Executive summary

Phase 2 implements a persistent SQLite property graph behind `GraphStore`, with immutable published revisions scoped by `(owner_scope, lesson_id, revision)`. It supports deterministic entity identities, independent aliases, directed and literal claims with explicit polarity, accepted/disputed/rejected review states, evidence attachment, graph validation, atomic publication, scoped lexical retrieval, bounded traversal and authorised evidence access and deletion.

The bundled worksheet graph contains 11 entities, 19 reviewed claims, five source evidence records, six aliases and three indexed source groups. It preserves both equations and coefficients and the solid/dashed label bindings, with no fabricated crop coordinates. The fixture is explicitly prepared, and is inaccessible through the live graph adapter. The graph is ready for Phase 3 checked reasoning; it does not execute numerical answers yet.

There are 82 new module-level or class-level concrete functions/methods, one previously implemented method modified, and 19 new abstract interface signatures (excluding three local fixture construction helpers). The full suite passed 112 tests, including all 67 Phase 1 regressions. No external service, new package or model was used. All implementation work is local on `pipeline` under Kaliagargi; the user's instruction is to hold the push.

## B. Architecture

```mermaid
flowchart TD
    A[Trusted caller / RequestContext] --> B[GraphStore interface]
    P[Prepared worksheet fixture] --> B
    S[Future source adapter] --> B
    B --> R[SQLite revisions and scoped transactions]
    R --> N[Nodes and aliases]
    R --> E[Evidence and trusted reviews]
    R --> C[Claims and support/contradict links]
    R --> I[Manifest and intact lexical chunks]
    N --> V[Graph integrity validation]
    E --> V
    C --> V
    I --> V
    V -->|Valid generation| PUB[Atomic complete revision and active pointer]
    PUB --> READ[Authorised scoped snapshot]
    READ --> Q[Anchor resolution, traversal and retrieval]
    Q --> BUNDLE[EvidenceBundle]
    READ --> ACCESS[LiveGraphAccess and Pipeline.get_evidence]
    BUNDLE --> REASON[Phase 3 checked reasoning]
```

```mermaid
sequenceDiagram
    participant C as Trusted caller
    participant G as SQLiteGraphStore
    participant DB as SQLite
    C->>G: begin_revision(context, lesson, spec)
    G->>DB: BEGIN IMMEDIATE and check matching complete/build
    DB-->>G: New token or existing complete ref
    C->>G: add_node, add_alias, add_evidence
    C->>G: review_evidence and add_claim
    C->>G: review_claim, set_manifest, index_chunks
    C->>G: validate_graph(build)
    G-->>C: Generation-bound ValidationReport
    C->>G: publish_revision(build, report)
    G->>DB: BEGIN IMMEDIATE, revalidate generation and active predecessor
    alt Eligible valid build
        G->>DB: Deactivate previous active, complete new revision, COMMIT
        G-->>C: Immutable GraphRef
    else Invalid, stale or competing revision
        G->>DB: ROLLBACK
        G-->>C: GraphIntegrityError or GraphConflictError
    end
    C->>G: get_evidence(context, ref, IDs)
    G-->>C: Authorised evidence with review provenance
```

```mermaid
flowchart LR
    F[Pinned Focus and query] --> AUTH[Owner and lesson allowlist]
    AUTH --> SNAP[Single scoped published snapshot]
    SNAP --> ANCHOR[Exact aliases and focus ranking]
    SNAP --> LEX[Lexical search in intact chunks]
    ANCHOR --> SEEDS[Candidate seeds]
    LEX --> SEEDS
    SEEDS --> WALK[Bounded directed graph traversal]
    WALK --> CHECK[Accepted evidence, polarity, conditions and time limits]
    CHECK --> OUT[EvidenceBundle with warnings and excluded claims]
```

SQLite tables `revisions`, `nodes`, `aliases`, `edges`, `evidence`, `claim_evidence`, `edge_conditions`, `search_chunks`, `chunk_nodes`, and `chunk_evidence` use composite revision keys. Defined foreign keys include the complete scope, cascades are confined to that scope, and incoming/outgoing edges and aliases have local indices. A manifest is staged on its revision. A partial unique index restricts each lesson to one active complete revision, one complete matching fingerprint and one matching in-progress build. The active pointer and complete status are updated in a single transaction after a fresh graph check.

Prior Phase 1 `Evidence`, `Focus`, `RequestContext`, `PdfLocation` and `VideoLocation` records are reused. `LiveGraphAccess` implements the existing `RetrievalPort` and new `EvidenceAccessPort`, allowing the application to inject graph access without coupling `Pipeline` to SQLite. Real source adapters will create their own live revision and publish it before returning a manifest in later phases.

## C. Repository structure

```text
pipeline/
  graph/
    __init__.py      Package boundary
    schema.py        Scoped revision, node, edge, support, manifest and receipt records
    build.py         Deterministic IDs, relation rules and manifest projection
    store.py         SQLite schema, transactions, lifecycle, persistence and reads
    integrity.py     Whole-graph integrity, conflict, cycle and unit checks
    search.py        Focus resolution, lexical ranking, bounded traversal and retrieval
    fixtures.py      Explicitly prepared worksheet graph construction
    access.py        Live-only evidence and retrieval adapter for Python integration
  __init__.py        Modified public get_evidence method
  ports.py           Modified LivePorts with optional evidence access protocol
tests/
  test_graph_schema.py       Typed record and ID invariants
  test_graph_store.py        Revision lifecycle and multiple SQLite connections
  test_graph_build.py        Node and edge identity, predicate rules
  test_graph_nodes.py        Scoped entity and aliases
  test_graph_evidence.py     Evidence provenance, review and physical bounds
  test_graph_claims.py       Claims, evidence merging, polarity and conflicts
  test_graph_index.py        Manifest projection and atomic index staging
  test_graph_integrity.py    Source scope, units, cycles and conflicts
  test_graph_publication.py  Atomic publication, stale reports and retries
  test_graph_reads.py        Authorised reads and cascade deletion
  test_graph_fixture.py      Prepared graph persistence across reopen
  test_graph_search.py       Anchor ranking, traversal caps, future-state isolation
  test_graph_access.py       Public Python access and prepared/live separation
docs/
  implementation/phase_02_knowledge_graph.md
  IMPLEMENTATION_STATUS.md, FUNCTION_REGISTRY.md, ARCHITECTURE.md,
  DATA_CONTRACTS.md, TESTING.md, DECISIONS.md, INTEGRATION_GUIDE.md
README.md                     Updated graph integration entry point
```

The code uses Python's standard `sqlite3`, `hashlib`, `json`, dataclasses, collections and existing PDF support. SQLite 3.49.1 was observed locally. Existing dependencies, fixtures, sample PDF and the prepared CLI remain intact. Test databases are in-memory or temporary, and no graph database or learner data is committed.

## D. Function implementation catalogue

Implementation status is local `IMPLEMENTED` for concrete graph functions and `MOCK_TESTED` for live-adapter integration with in-process synthetic graphs. Each entry lists the function, its input/processing/output, failure/test coverage, dependencies, and performance. Commit IDs are the implementation or latest relevant fix; the complete inventory is in section J. Source locations and graph data remain scoped. All validation methods return `None` for valid input.

### Graph schemas and stable identity — `pipeline/graph/schema.py`

| Function | Purpose and input → output | Dependency, example and error | Tests and complexity | Commit |
|---|---|---|---|---|
| `canonical_json` | JSON value → deterministic string; sort keys, reject NaN | json; `{"a":"−3"}` retains sign; unsupported type raises InputValidationError | test_graph_schema; O(encoded size) | a3b4a38 |
| `stable_id` | ordered identity parts → SHA-256 hex; canonical JSON then hash | hashlib/canonical_json; `("ab","c")` differs from `("a","bc")` | test_graph_schema; O(encoded size) | a3b4a38 |
| `normalize_label` | label → NFC/casefold/whitespace-normalized label | unicodedata; `F x² −3` → `f x² −3`; rejects blank | test_graph_schema; O(text size) | a3b4a38 |
| `location_from_dict` | exclusive PDF/video location mapping → typed location | Phase 1 location records; `{"page":1,"block_id":"b"}`; mixed source rejected | test_graph_evidence; O(1) | 78324af |
| `RevisionScope.__post_init__` | owner, lesson, revision → valid composite scope | require_text; missing ID rejected | test_graph_schema; O(1) fields | a3b4a38 |
| `RevisionScope.key` | scope → ordered SQL key tuple | `("owner","lesson","revision")` | test_graph_schema; O(1) | a3b4a38 |
| `RevisionSpec.__post_init__` | SHA-256, type, mode, language, versions and source bounds → checked spec | regex and Phase 1 primitives; wrong digest or bounds rejected | test_graph_schema; O(1) fields | a3b4a38 |
| `RevisionSpec.fingerprint` | full version tuple → stable cache ID | `rule_version` change yields new ID | test_graph_schema; O(version text) | a3b4a38 |
| `validate_location` | spec and typed source location → physical bounds check | `VideoLocation(0,100)` valid for duration 100, later start rejected | test_graph_evidence; O(1) | 78324af |
| `GraphRef.__post_init__` | scope → validated immutable revision pointer | RevisionScope; wrong type rejected | test_graph_schema; O(1) | a3b4a38 |
| `BuildHandle.__post_init__` | scope, token, reuse flag → checked handle | require_text; missing token rejected | test_graph_schema; O(1) | a3b4a38 |
| `Node.__post_init__` | scope, kind, anchor, ID, name, parent, item, attributes → validate deterministic identity and canonical attributes | stable_id/json; forged ID rejected | test_graph_schema; O(attributes) | 3a1021e |
| `Node.attributes` | immutable attributes JSON → fresh dictionary | json; mutating returned dict cannot alter stored attribute text | test_graph_schema; O(attributes) | a3b4a38 |
| `Alias.__post_init__` | node ID/text → checked alias | require_text; blank alias rejected | test_graph_schema, test_graph_nodes; O(text) | a3b4a38 |
| `ClaimEvidence.__post_init__` | evidence ID/role → supports or contradicts link | role allowlist; wrong role rejected | test_graph_schema; O(1) | a3b4a38 |
| `Edge.__post_init__` | scope, stable ID, predicate, endpoints/literal, polarity, qualifiers, source links, state → validated edge | stable_id and primitives; XOR target/literal, invalid state rejected | test_graph_schema; O(links/qualifiers) | a3b4a38 |
| `ManifestItem.__post_init__` | ID/location/optional visual → checked anchor | location records; mismatched PDF block ID rejected | test_graph_schema; O(1) | a3b4a38 |
| `GraphManifest.__post_init__` | typed items, declared coverage, warnings → navigation record | unique IDs, finite coverage 0–1; duplicate anchors rejected | test_graph_schema; O(items) | a3b4a38 |
| `SearchChunk.__post_init__` | grouped text, heading path, item/node/evidence IDs → checked chunk | mandatory item/evidence references; empty evidence rejected | test_graph_schema; O(references) | a3b4a38 |
| `ValidationReport.valid` | report → boolean absence of errors | `errors=()` is valid | test_graph_schema; O(1) | a3b4a38 |

`GraphSnapshot` and `DeletionReceipt` are immutable records created by the store. `GraphError`, `GraphConflictError`, `GraphNotFoundError` and `GraphIntegrityError` extend the existing PipelineError. Their typed failures are exercised through store, validation and access tests.

### Construction and integrity — `pipeline/graph/build.py`, `pipeline/graph/integrity.py`

| Function | Purpose and input → output | Dependency, example and error | Tests and complexity | Commit |
|---|---|---|---|---|
| `relation_rule` | predicate → allowed subject, object/literal/cardinality rule | fixed allowlist; unknown relationship GraphIntegrityError | test_graph_build; O(1) lookup | 3a1021e |
| `mint_node` | scope, kind, local anchor, attrs, name, parent/item/visual anchors → stable entity | stable_id/Node; repeated label under different parent yields different ID | test_graph_build; O(attributes) | 3a1021e |
| `validate_relation` | subject kind, predicate, target kind or literal → type checks | relation_rule; curve DEFINED_BY equation valid, page invalid | test_graph_build; O(1) | 3a1021e |
| `make_edge` | scoped nodes, predicate, polarity, qualifiers, evidence, version → proposed Edge | typed rule and stable ID; cross-scope target rejected | test_graph_build; O(sorted qualifiers/conditions) | 3a1021e |
| `claims_conflict` | two edges → same-scope contradictory polarity or competing single-valued fact | explicit qualifiers and typed literals; two different definitions conflict | test_graph_claims; O(qualifier sorting) | 566f81c |
| `manifest_from_lesson` | typed Lesson or validated prepared dict → GraphManifest | Phase 1 validation; sample returns three actual block anchors | test_graph_index; O(items) | 0f5b17f |
| `has_cycle` | directed arc tuple → boolean | Kahn traversal; `a→b→a` true | test_graph_integrity; O(V+E) | 684395b |
| `_applies_to` | relation and fact → qualifier/condition subset result | sets; unqualified header applies, unmatched alternate does not | test_table_value_inherits_header_units_and_rejects_conflict; O(qualifiers) | 30860b1 |
| `validate_graph` | candidate GraphSnapshot → ValidationReport | scope/FK-like checks, physical bounds, accepted support, conflicts, units and cycles; missing manifest or evidence blocks publish | test_graph_integrity and publication; O(records + conflict-group pairs) | 30860b1 |

### SQLite lifecycle and graph writes — `pipeline/graph/store.py`

| Function | Purpose and input → output | Dependency/example and error | Tests and complexity | Commit |
|---|---|---|---|---|
| `SQLiteGraphStore.__init__` | database path or in-memory → connection/schema v1 | sqlite3, composite foreign keys, schema version; unsupported DB version GraphError | test_graph_store; fixed schema setup | e3e40c2 |
| `close` | store → released connection | lock, sqlite3; used by all fixture and persistent tests | test_graph_store/fixture; O(1) | e3e40c2 |
| `_transaction` | write/read flag → transaction context | RLock, BEGIN IMMEDIATE or BEGIN, atomic commit/rollback; SQLite errors typed | test_graph_store/index/publication; cost of work | e3e40c2 |
| `_authorize` | RequestContext plus scope → access check | `require_lesson`; other owner denied | test_graph_nodes/reads; O(allowlist) | e3e40c2 |
| `_revision_row` | authorised DB and scope → one revision row | scoped PK lookup; missing GraphNotFoundError | test_graph_publication/reads; indexed | e3e40c2 |
| `_require_build` | DB, context, handle → mutable revision row | owner, token, status; stale/reused handle rejected | test_graph_store/publication; indexed | e3e40c2 |
| `_touch` | DB and scope → increment generation | scoped UPDATE; invalidates prior report | test_graph_publication stale report; indexed | e3e40c2 |
| `begin_revision` | context, lesson, spec → new/reused BuildHandle | fingerprint, unique indexes, token, active predecessor; duplicate active build blocked | test_graph_store/publication; indexed | e3e40c2 |
| `active_ref` | context, lesson ID → active GraphRef or None | scoped complete active lookup; other lesson denied | test_graph_store/publication; indexed | e3e40c2 |
| `fail_revision` | context, handle → mark candidate failed | token and explicit transaction; stale or wrong owner rejected | test_graph_store/publication; indexed | e3e40c2 |
| `_node_from_row` | scope + SQLite row → Node | Node validation, canonical attrs; malformed record fails | test_graph_nodes and fixture reopen; O(attrs) | acf4156 |
| `_node` | authorised scope and node ID → entity | scoped PK, missing GraphNotFoundError | test_graph_nodes/claims/index; indexed | acf4156 |
| `add_node` | authorised build, Node → inserted or matching node | stable ID+scope, parent check; conflicting attributes rejected | test_graph_nodes; indexed | acf4156 |
| `add_alias` | build, Alias → persisted alias | existing scoped entity, normalized alias; repeated alias idempotent | test_graph_nodes; indexed | acf4156 |
| `_evidence_from_row` | DB record → typed Evidence | JSON/location decoder; mismatch or missing reviewer rejected | test_graph_evidence/fixture; O(record) | 78324af |
| `_evidence` | authorised scope and ID → Evidence | scoped PK; missing evidence rejected | test_graph_evidence/claims/reads; indexed | 78324af |
| `add_evidence` | build, proposed Evidence → new or identical reviewed evidence | source bounds, revision, mode, opaque crop ID; rejects provider-approved or conflicting content | test_graph_evidence; indexed + record | 78324af |
| `review_evidence` | build, ID, state, trusted reviewer → updated Evidence | separate review; accepted dependent claims downgraded if evidence becomes invalid | test_graph_claims/evidence; scoped dependent update | 78324af |
| `_edge_from_row` | scoped edge row → Edge, evidence and conditions | scoped joins/lookups and reviewer check | test_graph_claims/fixture; O(links) | 566f81c |
| `_edge` | scope and ID → Edge | scoped PK and links; unknown claim rejected | test_graph_claims; indexed + links | 566f81c |
| `_merge_claim_evidence` | existing edge + links → whether changes made | validate every ref and role, attach new mentions; contrary link invalidates accepted claim | test_graph_claims; O(links + scoped reads) | 566f81c |
| `add_claim` | build and proposed Edge → persisted claim | typed endpoint checks, conditions and required support, transactional links; conflicting identity rejected | test_graph_claims; O(links + conditions) | 566f81c |
| `attach_evidence` | build, edge ID, source links → updated Edge | merge without replacing prior mentions; contradiction withheld | test_graph_claims; O(links) | 566f81c |
| `review_claim` | build, claim ID, review state, reviewer → reviewed Edge | accepted support required; conflicting reviewed values/polarity quarantined | test_graph_claims; O(conflict group + links) | 566f81c |
| `_manifest_from_row` | revision row → GraphManifest or None | JSON location decode; restores logical anchor | test_graph_index/fixture; O(items) | 0f5b17f |
| `set_manifest` | build and typed manifest → stage ordered items and warnings | physical bounds, coverage, expected page list; out-of-bounds/incomplete-full-coverage rejected | test_graph_index/publication; O(items) | 4cefa79 |
| `_chunk_from_row` | scoped chunk row → SearchChunk | item JSON and scoped node/evidence links | test_graph_index/fixture; O(links) | 0f5b17f |
| `index_chunks` | build, tuple of intact groups → staged lexical index | manifest and FK references; conflicting content rejected; batch rollback | test_graph_index; O(chunks+links) | 0f5b17f |
| `_snapshot` | authorised scope and revision row → GraphSnapshot | all SQL reads constrained to key; deterministic row order and record decoding | test_graph_fixture/integrity; O(revision records+links) | 684395b |
| `inspect_build` | context and mutable handle → candidate snapshot | token+scope, read transaction; stale handle rejected | test_graph_integrity/publication; O(revision) | 684395b |
| `snapshot` | context and published GraphRef → immutable scoped snapshot | complete-only check, authorisation; unbuilt refs denied | test_graph_publication/fixture; O(revision) | 684395b |
| `validate_graph` | context/build → generation-specific report | inspect_build and whole-graph checker | test_graph_publication; O(validation) | 72cc376 |
| `publish_revision` | context, handle, report → GraphRef | immediate transaction, recompute integrity, compare active predecessor, retry same complete ref | stale/forged report and concurrent rebuild tests; O(validation) | 4cefa79 |
| `get_evidence` | context/ref/IDs → typed evidence in requested order | authorised completed revision and scoped IDs; other owner or missing record denied | test_graph_reads; O(requested refs) | b7b6ed2 |
| `delete_revision` | context/ref → deletion receipt | transactional scoped cascades, collect opaque crop refs; idempotent absence, access denial | test_graph_reads; O(deleted revision) | b7b6ed2 |

`GraphStore` declares replaceable protocol signatures for all public lifecycle/write/read functions above. The SQLite implementation—not abstract signatures—is counted as concrete implementation. `turn_state` is intentionally left for Phase 3 conversational memory.

### Retrieval, fixture and application boundary

| Function | Purpose and input → output | Dependency/example and error | Tests and complexity | Commit |
|---|---|---|---|---|
| `RetrievalConstraints.__post_init__` / search | allowed predicates, depth and positive caps → checked limits | relation_rule, integer checks; zero cap rejected | test_graph_search; O(predicates) | 2017cda |
| `validate_focus` / search | snapshot + Focus → pinned source/item validation | manifest and locations; stale revision, wrong page/visual or future state rejected | test_graph_search; O(items) | 2017cda |
| `anchor_candidates` / search | snapshot, focus, mention → scored candidates and tie flag | normalize_label, aliases and visual/item parent; `solid curve` resolves f | test_graph_search; O(nodes+aliases) plus ranking | 2017cda |
| `evidence_available` / search | Evidence and optional time → bool | accepted review, video time/end checks | test_graph_search; O(1) | 2017cda |
| `visible_node_ids` / search | snapshot and optional time → eligible node IDs | source anchors/ancestors, accepted earlier support; future video node excluded | test_graph_search; O(nodes × ancestor depth + links) | 2017cda |
| `traverse` / search | snapshot, seeds, limits, direction, optional time → TraversalResult | adjacency, BFS, support/conditions and caps; unknown seeds rejected, excludes disputed | test_graph_search; O(scoped records+visited edges) | 2017cda |
| `_tokens` / search | text → normalized lexical tokens preserving arithmetic signs | regex, normalize_label; `x −3` preserves minus | test_graph_search via retrieve; O(text) | 2017cda |
| `retrieve` / search | snapshot, query, focus, limits → EvidenceBundle | aliases, lexical overlap/local boost, traversal; future/unaccepted chunks excluded | test_graph_search; O(scoped text + ranked chunks + traversal) | 2017cda |
| `GraphRetriever.__init__` / search | GraphStore → checked public retriever | snapshot callable required | test_graph_search; O(1) | 2017cda |
| `GraphRetriever.anchor_candidates` / search | context, ref, focus, mention → candidates | authorised snapshot then resolver | test_graph_search; O(scoped snapshot+ranking) | 2017cda |
| `GraphRetriever.traverse` / search | context, ref, seeds, limits, direction → traversal | authorisation via store, bounded output | test_graph_search; O(snapshot+walk) | 2017cda |
| `GraphRetriever.retrieve` / search | context, ref, query, focus, limits → bundle | scoped snapshot and retrieval | test_graph_search; O(snapshot+retrieve) | 2017cda |
| `build_prepared_worksheet` / fixtures | store/context/lesson ID → published prepared GraphRef | sample digest, guarded known content, fixture review, manifest and chunks; mismatch fails build | test_graph_fixture, search; O(fixture records) | 41edb98 |
| local `node` / fixtures | kind/anchor/name/parent/attrs → persisted Node | mint_node/add_node; scoped fixture ID | test_graph_fixture; indexed | 41edb98 |
| local `source` / fixtures | evidence ID/logical anchor/raw text → reviewed ID | Evidence/add_evidence/review_evidence; no guessed bbox | test_graph_fixture; indexed | 41edb98 |
| local `claim` / fixtures | subject/predicate/target or literal/evidence → reviewed Edge | make_edge/add_claim/review_claim; rejects conflict | test_graph_fixture; O(links) | 41edb98 |
| `LiveGraphAccess.__init__` / access | GraphStore → checked adapter | snapshot/get_evidence methods required | test_graph_access; O(1) | 3a60f63 |
| `LiveGraphAccess._live_snapshot` / access | context/lesson/revision → authorised live GraphSnapshot | refuses prepared revision even if same owner | test_graph_access; O(snapshot) | 3a60f63 |
| `LiveGraphAccess.get_evidence` / access | lesson/revision/IDs/context → source evidence | live-only guard, store read | test_graph_access; O(snapshot+refs) | 3a60f63 |
| `LiveGraphAccess.retrieve` / access | Focus/query/context → accepted evidence tuple | live-only guard, retrieve; typed focus required | test_graph_access; O(snapshot+retrieve) | 3a60f63 |
| `LivePorts.__post_init__` / ports | optional evidence port → dependency validation | `get_evidence` callable, preserving earlier adapter fields | test_graph_access/ports; O(1) | 3a60f63 |
| `Pipeline.get_evidence` / public facade | lesson/revision/IDs → ordered typed evidence | context allowlist, injected port; prepared/cross-revision/malformed output rejected | test_graph_access; O(refs) plus adapter | 3a60f63 |

## E. Input/output contracts

`RevisionSpec` provides source digest and source-specific physical bounds, analysis mode, language and parser/model/prompt/rule/analysis versions. Changing any component changes its cache fingerprint. `GraphRef.scope` binds the returned complete revision. The caller's `RequestContext.allowed_lesson_ids` must explicitly include the graph lesson for build, read, review and delete operations; subsequent operations cannot invent an identity from the learner question.

```python
from pipeline.contracts import Focus, PdfLocation, RequestContext, record_dict
from pipeline.graph.fixtures import build_prepared_worksheet
from pipeline.graph.search import GraphRetriever
from pipeline.graph.store import SQLiteGraphStore

context = RequestContext("owner", "session", ("worksheet",), "en", "request")
store = SQLiteGraphStore()  # isolated in-memory database
try:
    ref = build_prepared_worksheet(store, context, "worksheet")
    focus = Focus("worksheet", ref.scope.revision, "p1_curve_5",
                  PdfLocation(1, "p1_curve_5"), 0, "curve_5", 3)
    bundle = GraphRetriever(store).retrieve(context, ref, "solid curve and dashed curve", focus)
    print([record_dict(e) for e in bundle.graph.evidence if e.id.startswith("equation_")])
finally:
    store.close()
```

Observed equation text subset from the actual Phase 2 fixture retrieval:

```json
[
  {"id":"equation_g","raw_text":"g(x) = 5(x - 2)^2 - 3","location":{"page":1,"block_id":"p1_text","bbox":null}},
  {"id":"equation_f","raw_text":"f(x) = (x - 2)^2 - 3","location":{"page":1,"block_id":"p1_text","bbox":null}}
]
```

`bbox:null` explicitly denotes an unmeasured logical source anchor. Full Evidence includes `source_revision`, extraction method `prepared_fixture`, fixture model/version, and review state. The returned `EvidenceBundle` carries ranked anchors, complete selected chunks, graph nodes, claims, actual accepted links, evidence, excluded claim reasons and cap/coverage warnings. It is a reasoner input rather than a final answer.

## F. Execution walkthrough

1. Load the bundled PDF bytes and SHA-256 digest. `begin_revision` requests the scoped prepared fingerprint. A matching complete graph is reused, and a matching building revision raises a conflict rather than allowing competing writers.
2. Prepared PDF extraction produces `p1_text`, `p1_curve_1`, and `p1_curve_5`. The fixture checks known formula text and prepared visual parameters. It records five Evidence entries individually: native worksheet text, formula f, formula g and the prepared solid/dashed descriptions.
3. The fixture creates document, page, text, figure, two curves, two equations, shared vertex and two style labels. ID derivation includes scope, node kind, parent anchor and local anchor. Aliases such as `solid curve`, `dashed curve`, `f` and `g` remain separate from entity identity.
4. Proposals are stored as `proposed`. A separate explicit prepared fixture review accepts known source evidence and then claims. Both `DEFINED_BY` relationships carry the corresponding equation and visual-style references. Coefficients include raw signs and exact values. The shared vertex relation is a prepared statement supported by vertex-form source text, without running a live mathematical engine.
5. The manifest maps real physical page 1 and actual block IDs; no bounding box is guessed. Three lexical chunks preserve equations and style context. `validate_graph` checks endpoints, evidence, coverage, scopes and graph consistency. Publication rechecks the report generation and active predecessor inside one write transaction.
6. Retrieval freezes the dashed curve selection at x=3. The query `solid curve and dashed curve` matches prepared chunks and graph anchors. Bounded traversal obtains both equations and supporting sources. The smoke run returned all 11 nodes, all 19 accepted claims, five evidence records and three chunks without traversal warnings. Phase 3 will calculate and verify the difference with citations. No arithmetic answer was generated in Phase 2.

## G. Algorithms and engineering decisions

SQLite is sufficient for local prepared graph persistence, transactions, foreign keys and indexed scoped lookups without a network service or GPU. Each revision is immutable after publication and the active predecessor check prevents a slower stale build from superseding a newer completed revision. Reuse returns the pinned existing graph without reactivating an older revision. Publication retry with its original report is idempotent.

Deterministic IDs hash canonical JSON scope/kind/parent/local anchor. This avoids conflating f across separate examples or source revisions. Claims use an allowlisted predicate table with explicit node/literal types, polarity and qualifiers. Accepted claims require accepted supporting evidence; contradictory reviewed single-valued facts are quarantined rather than selected arbitrarily. Numeric table values inherit applicable header unit relations. Conflicting applicable units, reading-order cycles, missing support and scope/dangling references block publication. Directed circulation diagrams may contain cycles.

Search uses lexical token matching over intact scoped SQLite chunks, aliases and headings, with exact/local anchor scoring. It uses NFC to retain superscripts and minus signs in the search representation. It loads the authorised revision's snapshot and then traverses within default depth 2, 40 nodes, 80 claims, 160 evidence records and eight chunks. A claim is withheld if its required condition or supporting evidence would be truncated, and warnings are returned. Video time filtering excludes future source evidence and future state nodes. Semantic embeddings or SQLite FTS indexing can be evaluated against larger datasets before being added; the initial lexical implementation scans only the authorised revision.

The prepared fixture is English and uses checked logical PDF anchors. Review provenance labels a trusted prepared fixture review. The live adapter requires live revision mode and refuses prepared evidence. The pipeline's real source providers remain pending. Actual application authentication, trusted review privileges and storage of physical crop bytes are external integration responsibilities; graph deletion revokes graph access and removes DB references, returning opaque crop IDs for the future crop storage adapter. No physical crop assets are created by Phase 2.

## H. Test report

Command from repository root:

```powershell
python -m unittest discover -s tests -v
python -m compileall -q pipeline tests
```

Actual final test summary:

```text
----------------------------------------------------------------------
Ran 112 tests in 2.197s

OK
```

112 passed, 0 failed, 0 skipped. A subsequent quiet run after documentation updates also passed all 112 tests in 2.557 seconds. The original 67 Phase 1 tests remain unchanged and passed. Focused graph tests were run before each implementation commit; a first persistent-store test exposed a Windows file-handle cleanup issue in the test, which was corrected by explicitly closing its auxiliary SQLite connection and rerunning the suite.

| New test module | Count | Coverage |
|---|---:|---|
| test_graph_schema.py | 4 | Stable ID, revision fingerprint, record invariants |
| test_graph_store.py | 3 | Scoped builds, failure retry, separate persistent connections |
| test_graph_build.py | 3 | Entity identity, relation constraints and candidate shape |
| test_graph_nodes.py | 3 | Scope, parent references, stable conflicts, alias retries |
| test_graph_evidence.py | 4 | Physical bounds, opaque crops, review and provenance |
| test_graph_claims.py | 4 | Evidence merging, conflicting review, polarity and conditions |
| test_graph_index.py | 4 | Navigation anchors, source bounds and whole-batch rollback |
| test_graph_integrity.py | 5 | Dangling/scope failures, reading-order cycle, conflicting claims/units |
| test_graph_publication.py | 4 | Stale/forged reports, active predecessor, reuse and retries |
| test_graph_reads.py | 2 | Scoped evidence access, deletion cascade and isolation |
| test_graph_fixture.py | 1 | Prepared worksheet graph across persistent DB reload |
| test_graph_search.py | 6 | Focus, aliases, bounds, both operands, dispute/future-state rejection |
| test_graph_access.py | 2 | Local live-mode graph boundary with synthetic records, prepared isolation and invalid outputs |

45 new deterministic/local integration tests. SQLite and native PDF extraction run locally; the Phase 1 mock-provider tests continue to use mocks. Phase 2 access tests use synthetic live-mode graph records, not live source inference. The independent source processing, true learner questions, model evaluation and real providers remain untested because those functions belong to later phases.

## I. Performance report

Independent local one-run smoke measurement using Python 3.13.5, SQLite 3.49.1, an in-memory store and the bundled worksheet: fixture build and reviewed publication 113.99 ms; retrieval 3.14 ms. Result contained 11 nodes, 19 claims, five evidence records, six aliases in the stored graph, and three search chunks. This sample includes local PDF parsing but no real provider. These are single-run observations, not p50/p95 or production SLO measurements. Final 112-test suite duration was 2.197 seconds. No live provider calls, GPU inference, embeddings, tokens or billable requests occurred. Peak memory, larger-graph scan cost, real extraction accuracy, semantic retrieval and end-to-end learner latency remain unmeasured.

## J. Git report

Existing local branch `pipeline` was clean and 22 commits ahead of the remote at Phase 1 completion `6512982`. The Phase 0 remote tip was `8e95fa3`. The following 15 Phase 2 implementation commits were authored and committed as `Kaliagargi <183256171+Kaliagargi@users.noreply.github.com>`:

| Commit | Message | Functions / files |
|---|---|---|
| a3b4a38 | feat(graph): define scoped revision and typed graph contracts | graph/schema.py, graph package, test_graph_schema.py |
| e3e40c2 | feat(graph): initialize scoped SQLite storage and revision builds | graph/store.py lifecycle and SQL, test_graph_store.py |
| 3a1021e | feat(graph): mint deterministic entities and validate relationship types | graph/build.py, schema.py, test_graph_build.py |
| acf4156 | feat(graph): persist scoped entities and independent aliases | store.add_node/add_alias, test_graph_nodes.py |
| 78324af | feat(graph): preserve source evidence and separate trusted review | schema location codec, store evidence/review, test_graph_evidence.py |
| 566f81c | feat(graph): persist evidence-linked claims and quarantine review conflicts | build.claims_conflict, store claim/link/review, test_graph_claims.py |
| 0f5b17f | feat(graph): stage navigation manifests and scoped lexical chunks | manifest projection, store manifest/index, test_graph_index.py |
| 684395b | feat(graph): validate candidate snapshots and graph integrity | integrity.py, store snapshots, test_graph_integrity.py |
| 72cc376 | feat(graph): atomically publish validated immutable revisions | store.validate_graph/publish_revision, test_graph_publication.py |
| b7b6ed2 | feat(graph): read pinned evidence and delete scoped revisions transactionally | store.get_evidence/delete_revision, test_graph_reads.py |
| 41edb98 | feat(graph): build and persist the reviewed prepared worksheet fixture | fixtures.py, test_graph_fixture.py |
| 2017cda | feat(graph): resolve scoped aliases and retrieve bounded reviewed evidence | search.py, test_graph_search.py |
| 3a60f63 | feat(pipeline): expose scoped graph evidence and live retrieval ports | access.py, pipeline public method and ports, test_graph_access.py |
| 4cefa79 | fix(graph): make publication retries preserve active revision | store.publish_revision and manifest page count, test_graph_publication.py |
| 30860b1 | fix(graph): verify applicable table and direct units before publication | integrity.py, test_graph_integrity.py |

The report and living documents are committed in one final documentation commit. The commit cannot contain its own hash. User instruction is to hold both Phase 1 and Phase 2 commits locally; no push has been attempted. Author, branch and local tip verification are performed after the documentation commit.

## K. Limitations and technical debt

- Current dataset is the bundled worksheet plus synthetic graph/temporal/table fixtures. Actual live PDF geometry, OCR, visual and video analysis are later phases.
- SQLite full scoped snapshots are adequate for the current bounded lesson. Larger datasets require measured query/FTS optimization and optionally semantic retrieval. No global retrieval or vector index is used.
- `GraphManifest` stores revision navigation items and coverage; complete renderer lesson integration with a live source adapter follows Phase 5/6. Physical crop storage is not implemented; opaque crop references are removed from SQLite and returned in scoped deletion receipts for the future storage adapter.
- The trusted caller owns authentication and review privileges. Candidate inserts cannot self-approve; trusted review is explicit. Actual model review verification and evidence extraction quality need further implementation.
- `fail_revision` permits retry after an explicitly failed build. A process crash leaving a building row in the database needs an authorised administrative recovery workflow or future build lease; the store refuses to share or silently overwrite that build.
- Graph traversal preserve qualifying conditions, polarity and accepted evidence. Semantic intent parsing, expression verification, neuro-symbolic arithmetic, conversation memory and practice generation are future phases.
- Unit checks require explicit unitless or compatible graph labels. Unit conversion and domain-aware quantitative execution are Phase 3 responsibilities.
- No external provider or real learner evaluation has been performed. Access integration uses synthetic live-mode graph records, and the fixture remains separately marked as prepared.

## L. Run it yourself

PowerShell from the repository:

```powershell
Set-Location 'C:\Users\gargi\Downloads\pics\DrishtiAI'
git branch --show-current
python -m unittest discover -s tests -v
python -m unittest discover -s tests -p test_graph_fixture.py -v
python -m unittest discover -s tests -p test_graph_search.py -v
python -m unittest discover -s tests -p test_graph_publication.py -v
python -m compileall -q pipeline tests
git log --format='%h %an <%ae> %s' 6512982..HEAD
```

Expected: `pipeline`, all 112 passing tests, and Kaliagargi local commits. Run the Python example in section E through a PowerShell here-string piped to `python -` to retrieve both equations. `SQLiteGraphStore()` uses an isolated in-memory store; supply a private local database path to persist across processes, and always call `close()`. No package download or API credentials are required.

## M. Next phase readiness

The graph foundation provides scoped source facts, explicit evidence and accepted/disputed claims, local anchor candidates, bounded traversal and retrieval. Phase 3 should implement constrained intent parsing, entity/follow-up binding, typed operation plans, deterministic arithmetic (starting with quadratic value and comparison), unit/domain checking, verification of both operands and citations, clarification and successful-turn memory. Test unseen coefficients, swapped styles, x=0, reversal, equal values, ambiguous focus and cancellation-safe memory. Implementation of Phase 3 is awaiting the user's phase checkpoint instruction.
