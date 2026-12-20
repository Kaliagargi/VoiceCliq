import unittest
from dataclasses import replace

from pipeline import Pipeline
from pipeline.contracts import Evidence, PdfLocation, VideoLocation
from pipeline.graph.build import manifest_from_lesson, mint_node
from pipeline.graph.schema import GraphConflictError, GraphIntegrityError, GraphManifest, GraphNotFoundError, ManifestItem, SearchChunk
from pipeline.graph.store import SQLiteGraphStore
from pipeline.providers import ROOT
from test_graph_store import context, revision_spec


class GraphIndexTests(unittest.TestCase):
    def setUp(self):
        self.store = SQLiteGraphStore()
        self.addCleanup(self.store.close)
        self.ctx = context()
        self.build = self.store.begin_revision(self.ctx, "lesson", revision_spec())
        self.manifest = GraphManifest((ManifestItem("b", PdfLocation(1, "b")),), 1)
        self.node = self.store.add_node(self.ctx, self.build, mint_node(self.build.scope, "block", "b", {}, name="b", item_id="b"))
        self.evidence = self.store.add_evidence(self.ctx, self.build, Evidence("e", PdfLocation(1, "b"), self.build.scope.revision,
                                        "native", "1", "proposed", raw_text="Condition: except x = 0"))
        self.chunk = SearchChunk("c", "Value −3; except when x = 0", ("Heading", "Table"), ("b",), (self.node.id,), ("e",))

    def test_prepared_manifest_projection(self):
        lesson = Pipeline().pdf(ROOT / "examples/curves.pdf")
        manifest = manifest_from_lesson(lesson, coverage=1, warnings=("prepared fixture",))
        self.assertEqual([item.id for item in manifest.items], ["p1_text", "p1_curve_1", "p1_curve_5"])
        self.assertEqual(manifest.items[2].visual_id, "curve_5")
        self.assertIsNone(manifest.items[2].location.bbox)

    def test_manifest_physical_bounds_and_incomplete_coverage(self):
        self.store.set_manifest(self.ctx, self.build, self.manifest)
        self.store.set_manifest(self.ctx, self.build, self.manifest)
        for invalid in (GraphManifest((ManifestItem("b", PdfLocation(2, "b")),), 1),
                        GraphManifest((ManifestItem("b", VideoLocation(0)),), 1),
                        GraphManifest((), 0.5), GraphManifest((), 1, ("missing",))):
            with self.subTest(manifest=invalid), self.assertRaises(GraphIntegrityError):
                self.store.set_manifest(self.ctx, self.build, invalid)

    def test_index_requires_manifest_and_scoped_references(self):
        with self.assertRaises(GraphIntegrityError):
            self.store.index_chunks(self.ctx, self.build, (self.chunk,))
        self.store.set_manifest(self.ctx, self.build, self.manifest)
        self.store.index_chunks(self.ctx, self.build, (self.chunk,))
        self.store.index_chunks(self.ctx, self.build, (self.chunk,))
        with self.assertRaises(GraphConflictError):
            self.store.index_chunks(self.ctx, self.build, (replace(self.chunk, text="changed"),))
        with self.assertRaises(GraphIntegrityError):
            self.store.index_chunks(self.ctx, self.build, (replace(self.chunk, item_ids=("missing",)),))
        with self.assertRaises(GraphNotFoundError):
            self.store.index_chunks(self.ctx, self.build, (replace(self.chunk, evidence_ids=("missing",)),))

    def test_index_batch_failure_rolls_back_earlier_chunk(self):
        self.store.set_manifest(self.ctx, self.build, self.manifest)
        with self.assertRaises(GraphNotFoundError):
            self.store.index_chunks(self.ctx, self.build, (self.chunk, replace(self.chunk, id="bad", evidence_ids=("missing",))))
        # If the first insertion survived, the new content for that ID would conflict.
        self.store.index_chunks(self.ctx, self.build, (replace(self.chunk, text="replacement after rollback"),))
