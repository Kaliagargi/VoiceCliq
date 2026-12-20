import unittest
from decimal import Decimal as D

from pipeline.reasoning.errors import InsufficientEvidenceError, PlanValidationError
from pipeline.reasoning.rules import Quadratic, compare_values, decimal_text, evaluate_extremum, evaluate_quadratic, parse_decimal, parse_vertex_expression


class ReasoningRulesTests(unittest.TestCase):
    def test_bounded_decimal_and_format(self):
        self.assertEqual(parse_decimal("−1.25"), D("-1.25"))
        self.assertEqual(decimal_text(D("-0.000")), "0")
        self.assertEqual(decimal_text(D("10.500")), "10.5")
        for value in (True, "1e999999", "1+2", "NaN", 1000001, D("0.0000000000001")):
            with self.subTest(value=value), self.assertRaises(PlanValidationError):
                parse_decimal(value)
        with self.assertRaises(PlanValidationError):
            decimal_text(D("Infinity"))

    def test_vertex_form_parser_is_restricted(self):
        cases = {"f(x) = (x - 2)^2 - 3": (1, 2, -3), "g(x)=5(x−2)²−3": (5, 2, -3),
                 "y=-2*(x+1)^2+0.5": (-2, -1, D("0.5")), "(x)^2": (1, 0, 0)}
        for expression, expected in cases.items():
            self.assertEqual(parse_vertex_expression(expression), expected)
        for expression in ("__import__('os')", "x+x", "(x-1)**3", "0(x-2)^2", "3(x-2)^2+1;print(1)"):
            with self.subTest(expression=expression), self.assertRaises(InsufficientEvidenceError):
                parse_vertex_expression(expression)

    def test_quadratic_exact_unseen_coefficients_and_bounds(self):
        curve = Quadratic(D("-2.5"), D("-1"), D("4.25"), "kg", D("-5"), D("5"), D("-2"), D("2"))
        self.assertEqual(evaluate_quadratic(curve, D("0.5")).value, D("-1.375"))
        self.assertTrue(evaluate_quadratic(curve, D("3")).outside_plot)
        with self.assertRaises(InsufficientEvidenceError):
            evaluate_quadratic(curve, D("6"))
        with self.assertRaises(InsufficientEvidenceError):
            Quadratic(D(0), D(0), D(0), "unitless")

    def test_comparison_direction_zero_and_unit_validation(self):
        f = Quadratic(D(1), D(2), D(-3), "unitless")
        g = Quadratic(D(5), D(2), D(-3), "unitless")
        for x in (D(1), D(3)):
            first, second = evaluate_quadratic(f, x), evaluate_quadratic(g, x)
            self.assertEqual(compare_values(second, first).difference, D(4))
            self.assertEqual(compare_values(first, second).relation, "lower")
        self.assertEqual(compare_values(evaluate_quadratic(g, D(2)), evaluate_quadratic(f, D(2))).relation, "equal")
        with self.assertRaises(InsufficientEvidenceError):
            compare_values(evaluate_quadratic(f, D(0)), evaluate_quadratic(Quadratic(D(1),D(0),D(0),"kg"),D(0)))

    def test_extremum_unbounded_and_closed_domain(self):
        f = Quadratic(D(1), D(2), D(-3), "unitless")
        self.assertEqual(evaluate_extremum(f, "minimum").positions, (D(2),))
        self.assertIsNone(evaluate_extremum(f, "maximum").value)
        bounded = Quadratic(D(1), D(2), D(-3), "unitless", D(0), D(4))
        maximum = evaluate_extremum(bounded, "maximum")
        self.assertEqual(maximum.positions, (D(0), D(4)))
        self.assertEqual(maximum.value.value, D(1))
        restricted = Quadratic(D(-1), D(2), D(0), "unitless", D(3), D(4))
        self.assertEqual(evaluate_extremum(restricted, "maximum").positions, (D(3),))
        with self.assertRaises(InsufficientEvidenceError):
            evaluate_extremum(restricted, "vertex")
