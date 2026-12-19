import unittest
from dataclasses import replace
from decimal import Decimal as D

from pipeline.contracts import Focus, PdfLocation, RequestContext
from pipeline.graph.fixtures import build_prepared_worksheet
from pipeline.graph.store import SQLiteGraphStore
from pipeline.reasoning.errors import InsufficientEvidenceError, PlanValidationError
from pipeline.reasoning.grounding import fetch_support
from pipeline.reasoning.intent import IntentCandidate
from pipeline.reasoning.plans import PlanStep, compile_plan, execute_plan, spoken_number, validate_plan, verify_answer
from pipeline.reasoning.resolution import resolve_entities


class PlanTests(unittest.TestCase):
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

    def prepare(self, intent):
        bound = resolve_entities(intent, self.focus, self.snapshot)
        support = fetch_support(bound, self.snapshot)
        plan = compile_plan(bound, support)
        return plan, support

    def test_comparison_grounded_execution_and_citations(self):
        plan, support = self.prepare(IntentCandidate("COMPARE_AT", ("this one", "solid one")))
        self.assertEqual([step.action for step in plan.steps], ["EVALUATE_QUADRATIC", "EVALUATE_QUADRATIC", "COMPARE_VALUES"])
        checked = validate_plan(plan, support)
        draft = execute_plan(checked)
        self.assertIn("4 units higher", draft.answer)
        self.assertIn("negative two", draft.spoken_text)
        answer = verify_answer(checked, draft, support, "turn")
        self.assertEqual(answer.status, "answered")
        self.assertTrue({"equation_g", "equation_f", "style_g", "style_f"} <= {link.evidence_id for link in answer.citations})
        self.assertTrue(all(link.source_revision == self.ref.scope.revision for link in answer.citations))

    def test_reverse_equal_and_extrapolated(self):
        for operands, x, expected in ((('f', 'g'), D(3), "4 units lower"), (('g','f'), D(2), "equal"),
                                      (('g','f'), D(5), "outside the recorded plotted range")):
            plan, support = self.prepare(IntentCandidate("COMPARE_AT", operands, x, True))
            self.assertIn(expected, execute_plan(validate_plan(plan, support)).answer)

    def test_plan_and_answer_tampering_rejected(self):
        plan, support = self.prepare(IntentCandidate("COMPARE_AT", ("g", "f")))
        with self.assertRaises(PlanValidationError):
            PlanStep("EXECUTE_CODE")
        with self.assertRaises(PlanValidationError):
            validate_plan(plan, support, 2)
        modified = replace(plan, steps=plan.steps[:2] + (replace(plan.steps[2], references=(1, 0)),))
        with self.assertRaises(PlanValidationError):
            validate_plan(modified, support)
        checked = validate_plan(plan, support)
        draft = execute_plan(checked)
        for altered in (replace(draft, answer="five units"), replace(draft, evidence_ids=("equation_g",)), replace(draft, derivation=())):
            with self.subTest(altered=altered), self.assertRaises(PlanValidationError):
                verify_answer(checked, altered, support, "turn")

    def test_value_extremum_and_read_execution(self):
        for intent, expected in ((IntentCandidate("VALUE_AT", ("g",), D(0), True), "17"),
                                 (IntentCandidate("EXTREMUM", ("g",), extremum="minimum"), "-3"),
                                 (IntentCandidate("DESCRIBE"), "Dashed curve g")):
            plan, support = self.prepare(intent)
            draft = execute_plan(validate_plan(plan, support))
            self.assertIn(expected, draft.answer)
        plan, support = self.prepare(IntentCandidate("VALUE_AT", ("g",), D(0), True, unit="kg"))
        with self.assertRaises(InsufficientEvidenceError):
            validate_plan(plan, support)
        self.assertEqual(spoken_number(D("-2.5")), "negative two point five")

    def test_source_math_narration_distinguishes_subtraction_from_negative(self):
        from pipeline.reasoning.plans import _spoken_source
        text = _spoken_source("f(x) = (x - 2)^2 - 3; y = -2")
        self.assertIn("x minus 2 close parenthesis squared", text)
        self.assertIn("y equals negative 2", text)
