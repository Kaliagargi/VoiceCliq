import unittest

from pipeline.errors import InputValidationError
from pipeline.graph.build import make_edge, mint_node, relation_rule, validate_relation
from pipeline.graph.schema import ClaimEvidence, GraphIntegrityError, RevisionScope


class GraphBuildTests(unittest.TestCase):
    def setUp(self):
        self.scope = RevisionScope("owner", "lesson", "revision")
        self.curve = mint_node(self.scope, "curve", "p1_curve_1", {"equation": "(x−2)²−3"}, name="f")
        self.equation = mint_node(self.scope, "equation", "formula_f", {}, name="f(x)")

    def test_mint_node_scoped_identity(self):
        same = mint_node(self.scope, "curve", "p1_curve_1", {}, name="f")
        self.assertEqual(self.curve.id, same.id)
        different = mint_node(self.scope, "curve", "p1_curve_1", {}, name="f", parent_id="example-2")
        self.assertNotEqual(self.curve.id, different.id)
        other = mint_node(RevisionScope("other", "lesson", "revision"), "curve", "p1_curve_1", {}, name="f")
        self.assertNotEqual(self.curve.id, other.id)
        self.assertEqual(self.curve.attributes["equation"], "(x−2)²−3")
        with self.assertRaises(InputValidationError):
            mint_node(self.scope, "unknown", "b", {}, name="n")

    def test_rule_validation(self):
        self.assertTrue(relation_rule("DEFINED_BY").single_value)
        validate_relation("curve", "DEFINED_BY", "equation", None)
        validate_relation("equation", "COEFFICIENT_H", None, 0)
        validate_relation("equation", "DOMAIN_MIN", None, -1)
        validate_relation("curve", "PLOT_MAX", None, 4)
        for args in (("curve", "DEFINED_BY", "page", None), ("page", "DEFINED_BY", "equation", None),
                     ("equation", "COEFFICIENT_H", None, True), ("curve", "unknown", "equation", None)):
            with self.subTest(args=args), self.assertRaises(GraphIntegrityError):
                validate_relation(*args)

    def test_edge_identity_and_proposed_status(self):
        kwargs = dict(object_node=self.equation, polarity=True, qualifiers=("b", "a"),
                      evidence=(ClaimEvidence("e"),), extraction_version="1")
        edge = make_edge(self.scope, self.curve, "DEFINED_BY", **kwargs)
        self.assertEqual(edge.status, "proposed")
        self.assertEqual(edge.object_id, self.equation.id)
        self.assertEqual(edge.id, make_edge(self.scope, self.curve, "DEFINED_BY", **{**kwargs, "qualifiers": ("a", "b")}).id)
        self.assertNotEqual(edge.id, make_edge(self.scope, self.curve, "DEFINED_BY", **{**kwargs, "polarity": False}).id)
        other = mint_node(RevisionScope("other", "lesson", "revision"), "equation", "f", {}, name="f")
        with self.assertRaises(GraphIntegrityError):
            make_edge(self.scope, self.curve, "DEFINED_BY", **{**kwargs, "object_node": other})
