import unittest
from unittest.mock import Mock

from pipeline import Pipeline
from pipeline.config import PipelineConfig
from pipeline.contracts import Answer, Evidence, EvidenceLink, Focus, PdfLocation, RequestContext, VideoLocation
from pipeline.errors import AccessDeniedError, FeatureUnavailableError, InputValidationError, OutputValidationError
from pipeline.graph.access import LiveGraphAccess
from pipeline.graph.store import SQLiteGraphStore
from pipeline.ports import LivePorts
from pipeline.reasoning.engine import ReasoningEngine
from pipeline.reasoning.intent import RuleIntentProvider
from test_reasoning_engine import build_unseen_graph


class ReasoningPipelineTests(unittest.TestCase):
    def setUp(self):
        self.store = SQLiteGraphStore()
        self.addCleanup(self.store.close)
        self.ctx = RequestContext("owner", "session", ("lesson",), "en", "request")
        self.ref = build_unseen_graph(self.store, self.ctx)
        self.focus = Focus("lesson", self.ref.scope.revision, "f_block", PdfLocation(1, "f_block"), 0, "f_visual", 1)
        self.config = PipelineConfig(mode="live")
        self.access = LiveGraphAccess(self.store)
        self.engine = ReasoningEngine(self.store, RuleIntentProvider(), self.config)
        self.ai = Pipeline.live(self.config, self.ctx, LivePorts(Mock(), Mock(), evidence=self.access, retrieval=self.access, reasoning=self.engine))
        self.lesson = {"schema_version": "2.1", "mode": "live", "owner_scope": "owner", "lesson_id": "lesson",
                       "revision": self.ref.scope.revision, "source_type": "pdf", "pages": [{"page": 1, "blocks": [
                           {"id": "text", "kind": "text"}, {"id": "f_block", "kind": "figure", "visual_id": "f_visual"},
                           {"id": "g_block", "kind": "figure", "visual_id": "g_visual"}]}]}

    def test_detailed_live_question_and_legacy_projection(self):
        detailed = self.ai.ask_detailed(self.focus, "How much higher is this one than the solid one?", "session", "turn1")
        self.assertEqual(detailed.status, "answered")
        self.assertIn("20 units higher", detailed.answer)
        projected = self.ai.ask(self.lesson, "f_block", "How much higher is this one than the solid one at x=1?")
        self.assertIn("20 units higher", projected["answer"])
        self.assertFalse(projected["uncertain"])
        self.assertTrue({"formula_f", "formula_g"} <= {item["evidence_id"] for item in projected["citations"]})
        self.assertTrue(all(item["page"] == 1 and item["source_revision"] == self.ref.scope.revision for item in projected["citations"]))

    def test_live_focus_and_access_validation(self):
        self.assertIsNone(Pipeline._live_focus(self.lesson, "f_block").cursor_x)
        with self.assertRaises(InputValidationError):
            Pipeline._live_focus(self.lesson, "missing")
        with self.assertRaises(AccessDeniedError):
            self.ai.ask_detailed(self.focus, "question", "different", "turn")
        with self.assertRaises(FeatureUnavailableError):
            Pipeline().ask_detailed(self.focus, "question", "session", "turn")
        with self.assertRaises(FeatureUnavailableError):
            Pipeline.live(self.config, self.ctx, LivePorts(Mock(), Mock())).ask_detailed(self.focus, "question", "session", "turn")
        reasoning = Mock()
        with self.assertRaises(FeatureUnavailableError):
            Pipeline.live(self.config, self.ctx, LivePorts(Mock(), Mock(), reasoning=reasoning)).ask_detailed(self.focus, "question", "session", "turn")
        reasoning.ask_detailed.assert_not_called()

    def test_public_boundary_rejects_fabricated_citation(self):
        model = Mock()
        port = LivePorts(Mock(), Mock(), evidence=self.access, reasoning=model)
        ai = Pipeline.live(self.config, self.ctx, port)
        fake = Answer("t", "answered", "foo", "foo", False,
                      (EvidenceLink("formula_f", PdfLocation(1, "g_block"), self.ref.scope.revision),), (), self.ref.scope.revision)
        model.ask_detailed.return_value = fake
        with self.assertRaises(OutputValidationError):
            ai.ask_detailed(self.focus, "question", "session", "t")

    def test_public_boundary_rejects_future_video_citation(self):
        reasoning, evidence_port = Mock(), Mock()
        focus = Focus("lesson", "r", "m", VideoLocation(10), 0)
        source = Evidence("e", VideoLocation(15), "r", "video", "1", "accepted", raw_text="later",
                          timing_basis="estimate", modality="visible")
        evidence_port.get_evidence.return_value = (source,)
        reasoning.ask_detailed.return_value = Answer("t", "answered", "later", "later", False,
                                                     (EvidenceLink("e", source.location, "r"),), (), "r")
        ai = Pipeline.live(self.config, self.ctx, LivePorts(Mock(), Mock(), evidence=evidence_port, reasoning=reasoning))
        with self.assertRaises(OutputValidationError):
            ai.ask_detailed(focus, "question", "session", "t")
