import unittest
from dataclasses import replace
from unittest.mock import Mock

from pipeline.contracts import Evidence, Focus, PdfLocation, VideoLocation
from pipeline.errors import AccessDeniedError, InputValidationError
from pipeline.graph.build import make_edge, mint_node
from pipeline.graph.fixtures import build_prepared_worksheet
from pipeline.graph.schema import Alias, ClaimEvidence, GraphIntegrityError, GraphManifest, GraphRef, GraphSnapshot, ManifestItem, SearchChunk
from pipeline.graph.search import GraphRetriever, RetrievalConstraints, anchor_candidates, evidence_available, retrieve, traverse, validate_focus
from pipeline.graph.store import SQLiteGraphStore
from test_graph_store import context, revision_spec


class GraphSearchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.store = SQLiteGraphStore()
        cls.ctx = context()
        cls.ref = build_prepared_worksheet(cls.store, cls.ctx, "lesson")
        cls.snapshot = cls.store.snapshot(cls.ctx, cls.ref)
        cls.g = next(node for node in cls.snapshot.nodes if node.kind == "curve" and node.name == "g")
        cls.f = next(node for node in cls.snapshot.nodes if node.kind == "curve" and node.name == "f")
        cls.focus = Focus("lesson", cls.ref.scope.revision, "p1_curve_5", PdfLocation(1, "p1_curve_5"), 0, "curve_5", 0)

    @classmethod
    def tearDownClass(cls):
        cls.store.close()

    def test_focus_and_anchors(self):
        validate_focus(self.snapshot, self.focus)
        self.assertEqual(anchor_candidates(self.snapshot, self.focus, "this one").candidates[0].node_id, self.g.id)
        self.assertEqual(anchor_candidates(self.snapshot, replace(self.focus, visual_id=None), "this one").candidates[0].node_id, self.g.id)
        self.assertEqual(anchor_candidates(self.snapshot, self.focus, "solid curve").candidates[0].node_id, self.f.id)
        self.assertEqual(anchor_candidates(self.snapshot, self.focus, "unknown").candidates, ())
        for changed in (replace(self.focus, revision="stale"), replace(self.focus, visual_id="curve_1"),
                        replace(self.focus, location=PdfLocation(2, "p1_curve_5"))):
            with self.subTest(focus=changed), self.assertRaises(GraphIntegrityError):
                validate_focus(self.snapshot, changed)

    def test_repeated_aliases_are_ambiguous_or_locally_ranked(self):
        aliases = self.snapshot.aliases + (Alias(self.f.id, "shared"), Alias(self.g.id, "shared"))
        snapshot = replace(self.snapshot, aliases=aliases)
        focus = Focus("lesson", self.ref.scope.revision, "p1_text", PdfLocation(1, "p1_text"), 0)
        self.assertTrue(anchor_candidates(snapshot, focus, "shared").ambiguous)
        local = anchor_candidates(snapshot, self.focus, "shared")
        self.assertFalse(local.ambiguous)
        self.assertEqual(local.candidates[0].node_id, self.g.id)

    def test_traversal_direction_depth_and_caps(self):
        constraints = RetrievalConstraints(allowed_edges=("DEFINED_BY", "COEFFICIENT_A"), depth=1)
        result = traverse(self.snapshot, (self.g.id,), constraints=constraints, direction="outgoing")
        self.assertEqual({claim.predicate for claim in result.claims}, {"DEFINED_BY", "COEFFICIENT_A"})
        self.assertEqual(next(claim.literal for claim in result.claims if claim.predicate == "COEFFICIENT_A"), 5)
        self.assertTrue(all(item.review_state == "accepted" for item in result.evidence))
        incoming = traverse(self.snapshot, (self.g.id,), constraints=constraints, direction="incoming")
        self.assertEqual(incoming.claims, ())
        bounded = traverse(self.snapshot, (self.g.id,), constraints=replace(constraints, node_cap=1))
        self.assertEqual(len(bounded.nodes), 1)
        self.assertTrue(bounded.warnings)
        with self.assertRaises(InputValidationError):
            RetrievalConstraints(node_cap=0)
        with self.assertRaises(GraphIntegrityError):
            traverse(self.snapshot, ("missing",))

    def test_retrieval_both_curves_and_scope(self):
        retriever = GraphRetriever(self.store)
        bundle = retriever.retrieve(self.ctx, self.ref, "solid curve and dashed curve", self.focus)
        self.assertEqual(bundle.ref, self.ref)
        self.assertIn(self.g.id, {node.id for node in bundle.graph.nodes})
        self.assertIn(self.f.id, {node.id for node in bundle.graph.nodes})
        self.assertTrue({"equation_f", "equation_g"} <= {e.id for e in bundle.graph.evidence})
        self.assertTrue(all(e.review_state == "accepted" for e in bundle.graph.evidence))
        self.assertEqual(retriever.anchor_candidates(self.ctx, self.ref, self.focus, "g").candidates[0].node_id, self.g.id)
        self.assertTrue(retriever.traverse(self.ctx, self.ref, (self.g.id,)).nodes)
        with self.assertRaises(AccessDeniedError):
            retriever.retrieve(context("other"), self.ref, "curve", self.focus)

    def test_semantic_candidates_are_scoped_ranked_and_fall_back(self):
        scorer = Mock()
        remote = next(chunk for chunk in self.snapshot.chunks if self.f.id in chunk.node_ids
                      and self.focus.item_id not in chunk.item_ids)
        scorer.score.return_value = {remote.id: 1.0}
        retriever = GraphRetriever(self.store, scorer)
        constraints = RetrievalConstraints(chunk_cap=1)
        result = retriever.retrieve(self.ctx, self.ref, "unmatched vocabulary", self.focus, constraints)
        self.assertEqual(result.chunks[0].id, remote.id)
        self.assertEqual(scorer.score.call_args.args[2], self.ctx)
        scorer.score.return_value = {"foreign-chunk": 1.0}
        fallback = retriever.retrieve(self.ctx, self.ref, "unmatched vocabulary", self.focus, constraints)
        self.assertEqual(fallback.chunks, GraphRetriever(self.store).retrieve(
            self.ctx, self.ref, "unmatched vocabulary", self.focus, constraints).chunks)
        self.assertTrue(any("semantic reranking unavailable" in warning for warning in fallback.graph.warnings))
        disputed_id = remote.evidence_ids[0]
        disputed = replace(self.snapshot, evidence=tuple(replace(item, review_state="disputed")
                           if item.id == disputed_id else item for item in self.snapshot.evidence))
        raw_scorer = Mock(return_value={})
        retrieve(disputed, "unmatched vocabulary", self.focus, semantic_scorer=raw_scorer)
        self.assertTrue(all(disputed_id not in chunk.evidence_ids for chunk in raw_scorer.call_args.args[1]))
        bounded = retriever.retrieve(self.ctx, self.ref, "solid curve", self.focus,
                                     RetrievalConstraints(node_cap=1))
        node_ids = {node.id for node in bounded.graph.nodes}
        self.assertTrue(all(set(chunk.node_ids) <= node_ids for chunk in bounded.chunks))
        scorer.reset_mock()
        with self.assertRaises(AccessDeniedError):
            retriever.retrieve(context("other"), self.ref, "curve", self.focus)
        scorer.score.assert_not_called()

    def test_disputes_and_missing_conditions_are_withheld(self):
        claim = next(edge for edge in self.snapshot.edges if edge.subject_id == self.g.id and edge.predicate == "DEFINED_BY")
        disputed = replace(self.snapshot, edges=tuple(replace(edge, status="disputed") if edge.id == claim.id else edge for edge in self.snapshot.edges))
        result = traverse(disputed, (self.g.id,), constraints=RetrievalConstraints(allowed_edges=("DEFINED_BY",)))
        self.assertEqual(result.claims, ())
        self.assertTrue(any(item.claim_id == claim.id and "disputed" in item.reason for item in result.excluded))
        condition = mint_node(self.ref.scope, "condition", "condition", {}, name="except x=0")
        equation = next(node for node in self.snapshot.nodes if node.id == claim.object_id)
        qualified = make_edge(self.ref.scope, self.g, "DEFINED_BY", object_node=equation, polarity=True,
                              condition_ids=(condition.id,), evidence=(ClaimEvidence("equation_g"),), extraction_version="1")
        snapshot = replace(self.snapshot, nodes=self.snapshot.nodes + (condition,), edges=(replace(qualified, status="accepted"),))
        limited = traverse(snapshot, (self.g.id,), constraints=RetrievalConstraints(node_cap=2))
        self.assertEqual(limited.claims, ())
        self.assertTrue(limited.warnings)
        complete = traverse(snapshot, (self.g.id,), constraints=RetrievalConstraints(node_cap=3))
        self.assertIn(condition.id, {node.id for node in complete.nodes})
        self.assertEqual(len(complete.claims), 1)

    def test_retrieve_video_withholds_future_evidence_and_chunks(self):
        spec = revision_spec(source_type="youtube", page_count=None, duration_ms=100)
        scope = self.ref.scope
        node = mint_node(scope, "visual_state", "m1", {}, name="curve", item_id="m1")
        future_node = mint_node(scope, "visual_state", "m2", {}, name="future curve", item_id="m2")
        now = Evidence("now", VideoLocation(0, 5), scope.revision, "vision", "1", "accepted", raw_text="curve",
                       timing_basis="estimate", modality="visible")
        future = replace(now, id="later", location=VideoLocation(50), raw_text="curve changes")
        manifest = GraphManifest((ManifestItem("m1", VideoLocation(0, 20)), ManifestItem("m2", VideoLocation(50))), 1)
        snapshot = GraphSnapshot(GraphRef(scope), spec, 1, (node, future_node), (), (now, future), (),
                                 (SearchChunk("c1", "curve", (), ("m1",), (node.id,), ("now",)),
                                  SearchChunk("c2", "future curve", (), ("m2",), (future_node.id,), ("later",))), manifest)
        focus = Focus("lesson", scope.revision, "m1", VideoLocation(5), 0)
        self.assertTrue(evidence_available(now, 5))
        self.assertFalse(evidence_available(future, 5))
        self.assertEqual(anchor_candidates(snapshot, focus, "future curve").candidates, ())
        result = retrieve(snapshot, "curve", focus)
        self.assertEqual([chunk.id for chunk in result.chunks], ["c1"])
        self.assertEqual([item.id for item in result.graph.evidence], ["now"])
        self.assertNotIn(future_node.id, {item.id for item in result.graph.nodes})
        self.assertTrue(result.graph.warnings)
        scorer = Mock(return_value={"c1": 0.7})
        hybrid = retrieve(snapshot, "unmatched", focus, semantic_scorer=scorer)
        self.assertEqual([chunk.id for chunk in scorer.call_args.args[1]], ["c1"])
        self.assertEqual([item.id for item in hybrid.graph.evidence], ["now"])
