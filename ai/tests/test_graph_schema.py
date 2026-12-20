import unittest
from dataclasses import replace

from pipeline.contracts import PdfLocation
from pipeline.errors import InputValidationError
from pipeline.graph.schema import (Alias, BuildHandle, ClaimEvidence, Edge, GraphManifest, GraphRef, ManifestItem,
                                   Node, RevisionScope, RevisionSpec, SearchChunk, ValidationReport, canonical_json,
                                   normalize_label, stable_id)


class GraphSchemaTests(unittest.TestCase):
    def setUp(self):
        self.scope = RevisionScope("owner", "lesson", "revision")
        self.spec = RevisionSpec("a" * 64, "pdf", "prepared", "en", "1", "parser", "model", "prompt", "rules", page_count=1)

    def test_identity_and_spec(self):
        self.assertEqual(self.scope.key, ("owner", "lesson", "revision"))
        self.assertNotEqual(self.spec.fingerprint, replace(self.spec, rule_version="2").fingerprint)
        self.assertEqual(self.spec.fingerprint, replace(self.spec).fingerprint)
        self.assertNotEqual(stable_id("ab", "c"), stable_id("a", "bc"))
        self.assertEqual(canonical_json({"b": 1, "a": "−3"}), '{"a":"−3","b":1}')
        self.assertEqual(normalize_label("  F  x² −3 "), "f x² −3")
        with self.assertRaises(InputValidationError):
            canonical_json(float("nan"))
        for change in ({"source_digest": "bad"}, {"page_count": 0}, {"duration_ms": 1}, {"mode": "invalid"}):
            with self.subTest(change=change), self.assertRaises(InputValidationError):
                replace(self.spec, **change)
        with self.assertRaises(InputValidationError):
            RevisionScope("", "l", "r")

    def test_references_and_node(self):
        self.assertEqual(GraphRef(self.scope).scope, self.scope)
        self.assertFalse(BuildHandle(self.scope, "token").reused)
        node_id = stable_id(*self.scope.key, "curve", None, "curve_1")
        node = Node(self.scope, node_id, "curve", "curve_1", "f", None, "p1", "v", canonical_json({"sign": -3}))
        attrs = node.attributes
        attrs["sign"] = 3
        self.assertEqual(node.attributes["sign"], -3)
        self.assertEqual(Alias(node.id, "solid").text, "solid")
        with self.assertRaises(InputValidationError):
            replace(node, id="forged")
        with self.assertRaises(InputValidationError):
            GraphRef("scope")
        with self.assertRaises(InputValidationError):
            BuildHandle(self.scope, "")

    def test_edge_and_links(self):
        edge_id = stable_id(*self.scope.key, "a", "VALUE", None, -3, True, ["unitless"], [])
        edge = Edge(self.scope, edge_id, "a", "VALUE", None, -3, True, ("unitless",), (),
                    (ClaimEvidence("e"),), "proposed", "v1")
        self.assertEqual(edge.literal, -3)
        for change in ({"literal": None}, {"polarity": 1}, {"evidence": ()}, {"status": "unknown"}):
            with self.subTest(change=change), self.assertRaises(InputValidationError):
                replace(edge, **change)
        with self.assertRaises(InputValidationError):
            ClaimEvidence("e", "unknown")

    def test_manifest_chunk_and_report(self):
        item = ManifestItem("b", PdfLocation(1, "b"))
        manifest = GraphManifest((item,), 0.5, ("one region unavailable",))
        self.assertEqual(manifest.items[0].location.page, 1)
        with self.assertRaises(InputValidationError):
            ManifestItem("a", PdfLocation(1, "b"))
        with self.assertRaises(InputValidationError):
            GraphManifest((item, item), 1)
        chunk = SearchChunk("c", "f(x) = −3", ("heading",), ("b",), ("node",), ("e",))
        self.assertEqual(chunk.text, "f(x) = −3")
        with self.assertRaises(InputValidationError):
            replace(chunk, evidence_ids=())
        self.assertTrue(ValidationReport(self.scope, 0, (), ()).valid)
        self.assertFalse(ValidationReport(self.scope, 1, ("bad",), ()).valid)
