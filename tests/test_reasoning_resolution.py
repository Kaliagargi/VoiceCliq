import unittest
from dataclasses import replace
from decimal import Decimal as D

from pipeline.contracts import Focus, PdfLocation, RequestContext
from pipeline.graph.fixtures import build_prepared_worksheet
from pipeline.graph.store import SQLiteGraphStore
from pipeline.reasoning.intent import IntentCandidate
from pipeline.reasoning.resolution import build_glossary, choose_clarification, resolve_entities, resolve_followup, resolve_mention, same_topic


class ResolutionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.store = SQLiteGraphStore()
        cls.ctx = RequestContext("owner", "session", ("lesson",), "en", "request")
        cls.ref = build_prepared_worksheet(cls.store, cls.ctx, "lesson")
        cls.snapshot = cls.store.snapshot(cls.ctx, cls.ref)
        cls.focus = Focus("lesson", cls.ref.scope.revision, "p1_curve_5", PdfLocation(1, "p1_curve_5"), 0, "curve_5", 3)
        cls.f = next(node.id for node in cls.snapshot.nodes if node.kind == "curve" and node.name == "f")
        cls.g = next(node.id for node in cls.snapshot.nodes if node.kind == "curve" and node.name == "g")

    @classmethod
    def tearDownClass(cls):
        cls.store.close()

    def test_glossary_selected_style_binding_and_other(self):
        self.assertIn("solid curve", build_glossary(self.snapshot, self.focus))
        bound = resolve_entities(IntentCandidate("COMPARE_AT", ("this one", "solid one")), self.focus, self.snapshot)
        self.assertTrue(bound.ready)
        self.assertEqual(bound.entities, (self.g, self.f))
        self.assertEqual(bound.x, D(3))
        self.assertTrue(bound.binding_claim_ids)
        self.assertEqual(resolve_mention(self.snapshot, self.focus, "other one", {"curve"})[0], (self.f,))

    def test_explicit_zero_and_uncertain_parameter(self):
        bound = resolve_entities(IntentCandidate("COMPARE_AT", ("g", "f"), D(0), True), self.focus, self.snapshot)
        self.assertEqual(bound.x, D(0))
        implicit = resolve_entities(IntentCandidate("VALUE_AT", ("this",)), replace(self.focus, cursor_x=0), self.snapshot)
        self.assertEqual(implicit.x, D(0))
        ambiguous = resolve_entities(IntentCandidate("VALUE_AT", ("this",), None, True, missing_slots=("x",)), self.focus, self.snapshot)
        self.assertFalse(ambiguous.ready)
        self.assertIsNone(ambiguous.x)
        self.assertEqual(choose_clarification(ambiguous.issues), "Which x value did you mean?")

    def test_style_claim_cannot_be_self_approved(self):
        altered = replace(self.snapshot, edges=tuple(replace(edge, status="disputed") if edge.predicate == "HAS_STYLE" and edge.subject_id == self.f else edge for edge in self.snapshot.edges))
        bound = resolve_entities(IntentCandidate("COMPARE_AT", ("this one", "solid one")), self.focus, altered)
        self.assertFalse(bound.ready)
        self.assertEqual(bound.entities, (self.g, None))

    def test_followup_keeps_scope_and_pending_operand(self):
        previous = resolve_entities(IntentCandidate("COMPARE_AT", ("this one", "solid one")), self.focus, self.snapshot)
        next_turn = resolve_followup(IntentCandidate("FOLLOW_UP", x=D(1), x_explicit=True), self.focus, self.snapshot, previous)
        self.assertEqual((next_turn.entities, next_turn.x), ((self.g, self.f), D(1)))
        self.assertTrue(next_turn.ready)
        changed = replace(self.focus, selection_epoch=1)
        self.assertFalse(same_topic(self.focus, changed))
        self.assertFalse(resolve_followup(IntentCandidate("FOLLOW_UP", x=D(1), x_explicit=True), changed, self.snapshot, previous).ready)
        incomplete = resolve_entities(IntentCandidate("COMPARE_AT", ("g",)), self.focus, self.snapshot)
        complete = resolve_followup(IntentCandidate("FOLLOW_UP", ("f",)), self.focus, self.snapshot, incomplete)
        self.assertTrue(complete.ready)
        self.assertEqual(complete.entities, (self.g, self.f))
        incomplete_left = resolve_entities(IntentCandidate("COMPARE_AT", ("f",), missing_slots=("lhs",)), self.focus, self.snapshot)
        self.assertEqual(incomplete_left.entities, (None, self.f))
        completed_left = resolve_followup(IntentCandidate("FOLLOW_UP", ("g",)), self.focus, self.snapshot, incomplete_left)
        self.assertEqual(completed_left.entities, (self.g, self.f))
