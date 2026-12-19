import unittest
from dataclasses import replace
from decimal import Decimal as D

from pipeline.contracts import Evidence, Focus, PdfLocation, RequestContext
from pipeline.graph.build import make_edge, mint_node
from pipeline.graph.fixtures import build_prepared_worksheet
from pipeline.graph.schema import ClaimEvidence
from pipeline.graph.store import SQLiteGraphStore
from pipeline.reasoning.errors import InsufficientEvidenceError
from pipeline.reasoning.grounding import explain_claims, fetch_support, follow_relation, quadratic_operand, read_source, support_ids, table_lookup
from pipeline.reasoning.intent import IntentCandidate
from pipeline.reasoning.resolution import resolve_entities


class GroundingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.store = SQLiteGraphStore()
        cls.ctx = RequestContext("owner", "session", ("lesson",), "en", "request")
        cls.ref = build_prepared_worksheet(cls.store, cls.ctx, "lesson")
        cls.snapshot = cls.store.snapshot(cls.ctx, cls.ref)
        cls.focus = Focus("lesson", cls.ref.scope.revision, "p1_curve_5", PdfLocation(1, "p1_curve_5"), 0, "curve_5", 3)

    @classmethod
    def tearDownClass(cls):
        cls.store.close()

    def test_both_reviewed_quadratics_and_source_bindings(self):
        bound = resolve_entities(IntentCandidate("COMPARE_AT", ("this one", "solid one")), self.focus, self.snapshot)
        bundle = fetch_support(bound, self.snapshot)
        g, f = (quadratic_operand(bundle, entity) for entity in bound.entities)
        self.assertEqual((g.coefficients.a, f.coefficients.a), (D(5), D(1)))
        self.assertEqual((g.coefficients.unit, g.coefficients.plot_max), ("unitless", D(4)))
        self.assertIn("equation_g", g.evidence_ids)
        self.assertIn("style_f", f.evidence_ids)
        self.assertIn("dashed curve", g.label)

    def test_missing_or_conflicting_coefficients_block_arithmetic(self):
        bound = resolve_entities(IntentCandidate("VALUE_AT", ("g",)), self.focus, self.snapshot)
        bundle = fetch_support(bound, self.snapshot)
        operand = quadratic_operand(bundle, bound.entities[0])
        claim = next(edge for edge in bundle.graph.claims if edge.subject_id == operand.equation_id and edge.predicate == "COEFFICIENT_A")
        incomplete = replace(bundle, graph=replace(bundle.graph, claims=tuple(edge for edge in bundle.graph.claims if edge.id != claim.id)))
        with self.assertRaises(InsufficientEvidenceError):
            quadratic_operand(incomplete, bound.entities[0])
        with self.assertRaises(InsufficientEvidenceError):
            support_ids(bundle, (replace(claim, status="disputed"),))
        equation = next(node for node in bundle.graph.nodes if node.id == operand.equation_id)
        wrong = replace(make_edge(self.ref.scope, equation, "COEFFICIENT_A", literal=9, polarity=True,
                                  evidence=(ClaimEvidence("equation_g"),), extraction_version="test"), status="accepted")
        conflicting = replace(bundle, graph=replace(bundle.graph, claims=tuple(wrong if edge.id == claim.id else edge for edge in bundle.graph.claims)))
        with self.assertRaises(InsufficientEvidenceError):
            quadratic_operand(conflicting, bound.entities[0])
        restriction = replace(make_edge(self.ref.scope, equation, "DOMAIN_MAX", literal=1, polarity=True,
                                        evidence=(ClaimEvidence("equation_g"),), extraction_version="test"), status="disputed")
        with self.assertRaises(InsufficientEvidenceError):
            fetch_support(bound, replace(self.snapshot, edges=self.snapshot.edges + (restriction,)))

    def test_selected_read_and_supported_graph_relation(self):
        read = resolve_entities(IntentCandidate("DESCRIBE"), self.focus, self.snapshot)
        statement = read_source(fetch_support(read, self.snapshot), read)
        self.assertIn("Dashed curve g", statement.text)
        self.assertEqual(statement.evidence_ids, ("style_g",))
        explain = resolve_entities(IntentCandidate("EXPLAIN", ("g",)), self.focus, self.snapshot)
        bundle = fetch_support(explain, self.snapshot)
        result = follow_relation(bundle, explain.entities[0], "DEFINED_BY", "outgoing")
        self.assertIn("g(x)", result.text)
        self.assertIn("equation_g", result.evidence_ids)
        explanation = explain_claims(bundle, explain)
        self.assertTrue(explanation.claim_ids)
        self.assertIn("g is defined by g(x)", explanation.text)

    def test_table_lookup_zero_blank_and_header_unit(self):
        scope = self.ref.scope
        table = mint_node(scope, "table", "table", {}, name="mass table", item_id="p1_text")
        row = mint_node(scope, "row", "row", {}, name="A", parent_id=table.id)
        column = mint_node(scope, "column", "column", {}, name="mass", parent_id=table.id)
        cell = mint_node(scope, "cell", "cell", {}, name="A mass", parent_id=row.id)
        unit = mint_node(scope, "unit", "kg", {}, name="kg", parent_id=table.id)
        source = Evidence("table_e", PdfLocation(1, "p1_text"), scope.revision, "synthetic", "1", "accepted", raw_text="Mass table row A mass: 0 kg")
        def edge(subject, predicate, target=None, literal=None):
            return replace(make_edge(scope, subject, predicate, object_node=target, literal=literal, polarity=True,
                                     evidence=(ClaimEvidence(source.id),), extraction_version="1"), status="accepted")
        row_link = edge(cell, "HAS_ROW_HEADER", row)
        col_link = edge(cell, "HAS_COLUMN_HEADER", column)
        units = edge(column, "HAS_UNIT", unit)
        value = edge(cell, "VALUE", literal=0)
        snapshot = replace(self.snapshot, nodes=self.snapshot.nodes + (table, row, column, cell, unit),
                           evidence=self.snapshot.evidence + (source,), edges=self.snapshot.edges + (row_link, col_link, units, value))
        focus = Focus("lesson", scope.revision, "p1_text", PdfLocation(1, "p1_text"), 0)
        bound = resolve_entities(IntentCandidate("TABLE_LOOKUP", ("mass table", "A", "mass")), focus, snapshot)
        self.assertTrue(bound.ready)
        result = table_lookup(fetch_support(bound, snapshot), bound.entities)
        self.assertIn("0 kg", result.text)
        self.assertIn(source.id, result.evidence_ids)
        blank = edge(cell, "VALUE", literal="blank")
        changed = replace(snapshot, edges=tuple(blank if claim.id == value.id else claim for claim in snapshot.edges))
        self.assertIn("blank", table_lookup(fetch_support(bound, changed), bound.entities).text)
