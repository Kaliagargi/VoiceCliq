import unittest
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from fractions import Fraction

from pipeline.contracts import EvidenceLink, Focus, PdfLocation, RequestContext
from pipeline.errors import InputValidationError
from pipeline.learning.contracts import AttemptResult, ConceptSelection, PracticeItem
from pipeline.learning.practice import _number, choose_x, grade_response
from pipeline.learning.state import LearningState, _Rubric
from pipeline.reasoning.errors import PlanValidationError
from pipeline.reasoning.rules import Quadratic


class PracticeUnitTests(unittest.TestCase):
    def test_number_parser_rejects_expressions_and_accepts_equivalents(self):
        for response in ("0.5", "1/2", "5e-1", "zero point five"):
            self.assertEqual(_number(response), Fraction(1, 2))
        self.assertEqual(_number("negative two"), Fraction(-2))
        for response in ("2+2", "1/0", "NaN", "__import__('x')", "1e99"):
            with self.subTest(response=response), self.assertRaises(PlanValidationError):
                _number(response)

    def test_variation_respects_domain_and_plot_bounds(self):
        coefficients = Quadratic(Decimal(1), Decimal(0), Decimal(-2), "unitless",
                                 Decimal("8.5"), Decimal("10"), Decimal("8.6"), Decimal("9.0"))
        selected = {choose_x(coefficients, seed, 9.0) for seed in range(10)}
        self.assertEqual(selected, {Decimal("8.6")})
        with self.assertRaises(InputValidationError):
            choose_x(coefficients, -1)

    def test_text_rubric_normalizes_punctuation_consistently(self):
        item = self.make_item()
        rubric = _Rubric(item, "text", "N/A.", None, Decimal(0), (), "N/A.")
        self.assertEqual(grade_response(rubric, "n/a"), ("correct", None))
        self.assertEqual(grade_response(rubric, "wrong"), ("incorrect", None))
        self.assertEqual(grade_response(rubric, " . ")[0], "clarify")

    @staticmethod
    def make_item():
        focus = Focus("lesson", "revision", "block", PdfLocation(1, "block"), 1)
        concept = ConceptSelection(focus, "node", "selected", "block")
        return PracticeItem("item", "version", concept, "Prompt", (EvidenceLink("e", focus.location, focus.revision),))

    def test_concurrent_attempt_replay_counts_once_and_capacity_is_bounded(self):
        ctx = RequestContext("owner", "session", ("lesson",), "en", "request")
        item = self.make_item()
        rubric = _Rubric(item, "text", "answer", None, Decimal(0), (), "answer")
        state = LearningState(capacity=1)
        state.save_rubric(ctx, rubric)
        result = AttemptResult("attempt", item.item_id, item.version, "correct")
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: state.save_attempt(ctx, result, "digest"), range(2)))
        self.assertEqual(results, [result, result])
        self.assertEqual(state.get_progress(ctx, item.concept).graded_attempts, 1)
        with self.assertRaises(InputValidationError):
            state.save_attempt(ctx, AttemptResult("other", item.item_id, item.version, "correct"), "digest")
        self.assertEqual(state.get_progress(ctx, item.concept).correct_attempts, 1)
