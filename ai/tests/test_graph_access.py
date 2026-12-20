import unittest
from unittest.mock import Mock

from pipeline import Pipeline
from pipeline.config import PipelineConfig
from pipeline.contracts import Evidence, Focus, PdfLocation
from pipeline.errors import AccessDeniedError, FeatureUnavailableError, OutputValidationError
from pipeline.graph.access import LiveGraphAccess
from pipeline.graph.fixtures import build_prepared_worksheet
from pipeline.graph.schema import GraphIntegrityError
from pipeline.graph.store import SQLiteGraphStore
from pipeline.ports import LivePorts
from test_graph_publication import populate
from test_graph_store import context, revision_spec


class GraphAccessTests(unittest.TestCase):
    def setUp(self):
        self.store = SQLiteGraphStore()
        self.addCleanup(self.store.close)
        self.ctx = context()
        self.build = self.store.begin_revision(self.ctx, "lesson", revision_spec(mode="live"))
        populate(self.store, self.ctx, self.build)
        self.ref = self.store.publish_revision(self.ctx, self.build, self.store.validate_graph(self.ctx, self.build))
        self.access = LiveGraphAccess(self.store)

    def test_live_scope_and_prepared_isolation(self):
        ports = LivePorts(Mock(), Mock(), evidence=self.access, retrieval=self.access)
        pipeline = Pipeline.live(PipelineConfig(mode="live"), self.ctx, ports)
        evidence = pipeline.get_evidence("lesson", self.ref.scope.revision, ("e",))
        self.assertEqual(evidence[0].raw_text, "Evidence")
        focus = Focus("lesson", self.ref.scope.revision, "b", PdfLocation(1, "b"), 0)
        self.assertEqual(self.access.retrieve(focus, "Evidence", self.ctx), evidence)
        with self.assertRaises(AccessDeniedError):
            pipeline.get_evidence("private", self.ref.scope.revision, ("e",))
        fixture = build_prepared_worksheet(self.store, self.ctx, "lesson")
        with self.assertRaises(GraphIntegrityError):
            pipeline.get_evidence("lesson", fixture.scope.revision, ("equation_f",))

    def test_missing_port_and_invalid_output(self):
        with self.assertRaises(FeatureUnavailableError):
            Pipeline().get_evidence("lesson", "rev", ("e",))
        with self.assertRaises(FeatureUnavailableError):
            Pipeline.live(PipelineConfig(mode="live"), self.ctx, LivePorts(Mock(), Mock())).get_evidence("lesson", "rev", ("e",))
        port = Mock()
        pipeline = Pipeline.live(PipelineConfig(mode="live"), self.ctx, LivePorts(Mock(), Mock(), evidence=port))
        for output in ([], (), (Evidence("e", PdfLocation(1, "b"), "wrong", "native", "1", "proposed", raw_text="text"),),
                       (Evidence("e", PdfLocation(1, "b"), "rev", "prepared_fixture", "1", "accepted", raw_text="text"),)):
            port.get_evidence.return_value = output
            with self.subTest(output=output), self.assertRaises(OutputValidationError):
                pipeline.get_evidence("lesson", "rev", ("e",))
