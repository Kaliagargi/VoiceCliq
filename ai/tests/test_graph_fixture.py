import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from pipeline.errors import AccessDeniedError
from pipeline.graph.fixtures import build_prepared_worksheet
from pipeline.graph.store import SQLiteGraphStore
from test_graph_store import context


class WorksheetFixtureTests(unittest.TestCase):
    def test_prepared_graph_persists_reviewed_equations_and_reuses(self):
        ctx = context()
        with TemporaryDirectory() as directory:
            database = Path(directory) / "worksheet.db"
            store = SQLiteGraphStore(database)
            try:
                ref = build_prepared_worksheet(store, ctx, "lesson")
                self.assertEqual(build_prepared_worksheet(store, ctx, "lesson"), ref)
                first = store.snapshot(ctx, ref)
                self.assertEqual(first.spec.mode, "prepared")
                self.assertEqual(first.manifest.items[2].id, "p1_curve_5")
                self.assertEqual(len(first.evidence), 5)
                self.assertTrue(all(e.review_state == "accepted" and e.location.bbox is None for e in first.evidence))
                equations = {node.name: node.attributes["coefficients"] for node in first.nodes if node.kind == "equation"}
                self.assertEqual(equations, {"f(x)": {"a": 1, "h": 2, "k": -3}, "g(x)": {"a": 5, "h": 2, "k": -3}})
                self.assertEqual(len([edge for edge in first.edges if edge.predicate == "DEFINED_BY" and edge.status == "accepted"]), 2)
                self.assertEqual(len([edge for edge in first.edges if edge.predicate == "HAS_UNIT" and edge.status == "accepted"]), 2)
                self.assertEqual({edge.literal for edge in first.edges if edge.predicate in ("PLOT_MIN", "PLOT_MAX")}, {0, 4})
            finally:
                store.close()
            reopened = SQLiteGraphStore(database)
            try:
                self.assertEqual(reopened.snapshot(ctx, ref), first)
                with self.assertRaises(AccessDeniedError):
                    reopened.snapshot(context("other"), ref)
            finally:
                reopened.close()
