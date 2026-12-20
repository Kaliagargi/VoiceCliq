import unittest
from decimal import Decimal as D
from unittest.mock import Mock

from pipeline.config import PipelineConfig
from pipeline.contracts import RequestContext
from pipeline.errors import OutputValidationError, ProviderTimeoutError
from pipeline.reasoning.errors import PlanValidationError
from pipeline.reasoning.intent import RuleIntentProvider, extract_x, normalize_math_number, parse_intent


class IntentTests(unittest.TestCase):
    def setUp(self):
        self.ctx = RequestContext("owner", "session", ("lesson",), "en", "request")
        self.glossary = ("f", "g", "solid curve", "dashed curve")

    def parse(self, question, provider=None):
        return parse_intent(question, self.glossary, None, self.ctx, PipelineConfig(), provider or RuleIntentProvider())[0]

    def test_math_normalization(self):
        for source, value in (("negative one", -1), ("-one", -1), ("minus 1.25", D("-1.25")), ("zero", 0),
                              ("twenty-three", 23), ("one hundred and five", 105), ("two point zero five", D("2.05"))):
            self.assertEqual(normalize_math_number(source), value)
        for source in ("one two", "for", "two point", "minus", "1+2"):
            with self.subTest(source=source), self.assertRaises(PlanValidationError):
                normalize_math_number(source)

    def test_extract_x_explicit_zero_negative_and_ambiguity(self):
        self.assertEqual(extract_x("What is g at x equals negative one?").values, (D(-1),))
        self.assertEqual(extract_x("at x=0").values, (D(0),))
        self.assertEqual(extract_x("g(2.5)").values, (D("2.5"),))
        self.assertEqual(extract_x("what is g at negative 1.25?").values, (D("-1.25"),))
        self.assertFalse(extract_x("How much higher is this one?").explicit)
        self.assertTrue(extract_x("at one or minus one?").ambiguous)
        self.assertTrue(extract_x("at x=1+2").ambiguous)

    def test_local_provider_comparison_followup_and_extremum(self):
        candidate = self.parse("How much higher is this one than the solid one?")
        self.assertEqual((candidate.operation, candidate.mentions), ("COMPARE_AT", ("this one", "solid one")))
        self.assertEqual(self.parse("Compare f and g at x equals three").x, D(3))
        self.assertEqual(self.parse("And at one?").operation, "FOLLOW_UP")
        self.assertEqual(self.parse("And at one?").x, D(1))
        self.assertEqual(self.parse("What is the maximum of g?").extremum, "maximum")
        self.assertEqual(self.parse("What is g at zero in kg?").unit, "kg")
        self.assertEqual(self.parse("How much higher than the solid curve?").missing_slots, ("lhs",))
        self.assertEqual(self.parse("What is the weather?").operation, "UNKNOWN")
        change = self.parse("What changed?")
        self.assertEqual((change.operation, change.predicate, change.direction), ("FOLLOW_EDGE", "SUPERSEDES", "outgoing"))

    def test_provider_cannot_inject_answer_or_unmentioned_entity(self):
        provider = Mock()
        for output in (({"operation": "EXECUTE"},), ({"operation": "VALUE_AT", "mentions": ["g"]},),
                       ({"operation": "VALUE_AT", "answer": "4"},), ({"operation": "VALUE_AT", "x": "3"},)):
            provider.parse_intent.return_value = output
            with self.subTest(output=output), self.assertRaises(OutputValidationError):
                self.parse("What is f?", provider)

    def test_conflicting_numeric_provider_proposal_is_clarified(self):
        provider = Mock()
        provider.parse_intent.return_value = ({"operation": "VALUE_AT", "mentions": ["f"], "x": 3},)
        candidate = self.parse("What is f at x=0?", provider)
        self.assertIsNone(candidate.x)
        self.assertIn("x", candidate.missing_slots)
        provider.parse_intent.side_effect = TimeoutError("private")
        with self.assertRaises(ProviderTimeoutError):
            self.parse("What is f?", provider)
