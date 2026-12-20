"""General spoken/recognised number forms observed in live recorded speech (Phase 4 run 1)."""

import unittest
from decimal import Decimal

from pipeline.reasoning.errors import PlanValidationError
from pipeline.reasoning.intent import extract_x, normalize_math_number


class MathSpeechFormTests(unittest.TestCase):
    def test_mixed_word_and_digit_decimals(self):
        cases = {"point 5": "0.5", "2 point 5": "2.5", "point 7 5": "0.75", "point 75": "0.75",
                 "negative point 5": "-0.5", "minus 2 point 25": "-2.25", "point five": "0.5"}
        for text, expected in cases.items():
            self.assertEqual(normalize_math_number(text), Decimal(expected), text)
        for text in ("point", "point x", "point point 5"):
            with self.assertRaises(PlanValidationError):
                normalize_math_number(text)

    def test_equal_to_phrasing(self):
        for text, expected in (("at x equal to minus 3", "-3"), ("when x is equal to 2 point 75", "2.75"),
                               ("x equals 4", "4"), ("at point 5", "0.5")):
            parameter = extract_x(text)
            self.assertEqual(parameter.values, (Decimal(expected),), text)
            self.assertFalse(parameter.ambiguous, text)

    def test_digit_led_phrases_are_not_truncated(self):
        # Previously "2 point 75" was silently read as 2.
        self.assertEqual(extract_x("at 2 point 75").values, (Decimal("2.75"),))
        # Arithmetic or run-on digits are ambiguous rather than silently truncated.
        self.assertTrue(extract_x("at 3 minus 1").ambiguous)
        self.assertTrue(extract_x("at 1 2").ambiguous)


    def test_recogniser_commas(self):
        # Live voice run 2: Whisper wrote "And at, negative, 2.5."
        self.assertEqual(extract_x("And at, negative, 2.5.").values, (Decimal("-2.5"),))
        # A thousands separator is never truncated to its first group.
        self.assertTrue(extract_x("at 1,000").ambiguous)

if __name__ == "__main__":
    unittest.main()
