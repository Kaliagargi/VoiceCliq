import unittest
from unittest.mock import Mock

from pipeline import Pipeline
from pipeline.config import PipelineConfig
from pipeline.contracts import Lesson, PdfBlock, PdfPage, RequestContext, VideoMoment
from pipeline.errors import AccessDeniedError, ConfigurationError, FeatureUnavailableError, InputValidationError
from pipeline.ports import LivePorts
from pipeline.providers import Prepared, ROOT


class PipelineLiveTests(unittest.TestCase):
    def setUp(self):
        self.config = PipelineConfig(mode="live", max_pdf_bytes=10000)
        self.context = RequestContext("owner", "s", ("known",), "en", "req")
        self.pdf = Mock()
        self.video = Mock()
        self.ports = LivePorts(self.pdf, self.video)

    def test_construction_is_explicit(self):
        self.assertIsInstance(Pipeline().provider, Prepared)
        worker = Pipeline.live(self.config, self.context, self.ports)
        self.assertIsNone(worker.provider)
        self.assertIs(worker.ports, self.ports)
        for args in ((PipelineConfig(), self.context, self.ports), (self.config, None, self.ports),
                     (self.config, self.context, None)):
            with self.subTest(args=args), self.assertRaises(ConfigurationError):
                Pipeline.live(*args)
        with self.assertRaises(ConfigurationError):
            Pipeline(Prepared(), config=self.config, context=self.context, ports=self.ports)
        with self.assertRaises(ConfigurationError):
            Pipeline(ports=self.ports)
        with self.assertRaises(ConfigurationError):
            Pipeline(object())

        class IncompleteProvider:
            mode = "test"

        with self.assertRaises(ConfigurationError):
            Pipeline(IncompleteProvider())

        class IncorrectlyLabelledProvider(Prepared):
            mode = "live"

        with self.assertRaises(ConfigurationError):
            Pipeline(IncorrectlyLabelledProvider())

    def test_live_pdf_routes_actual_bounded_bytes_and_identity(self):
        def analyze(data, request, progress):
            self.assertTrue(data.startswith(b"%PDF-"))
            self.assertIs(request.context, self.context)
            self.assertIs(request.config, self.config)
            progress("read_pdf")
            return Lesson(lesson_id=request.lesson_id, owner_scope=request.context.owner_scope,
                          revision="adapter-rev", graph_revision="adapter-graph", analysis_version=self.config.analysis_version,
                          language="en", source_type="pdf", visuals=(), capabilities=("read",), warnings=(), coverage=0.5,
                          pages=(PdfPage(1, (PdfBlock("b", "text", text="Mock adapter output"),)),))

        self.pdf.analyze_pdf.side_effect = analyze
        events = []
        worker = Pipeline.live(self.config, self.context, self.ports, events.append)
        data = (ROOT / "examples/curves.pdf").read_bytes()
        first = worker.pdf(data)
        second = worker.pdf(ROOT / "examples/curves.pdf")
        self.assertEqual(first["pages"][0]["blocks"][0]["text"], "Mock adapter output")
        self.assertNotEqual(first["lesson_id"], second["lesson_id"])
        self.assertEqual(events[:3], ["analyze_pdf", "read_pdf", "validate_lesson"])
        self.assertEqual(self.pdf.analyze_pdf.call_count, 2)
        with self.assertRaises(InputValidationError):
            worker.pdf(b"%PDF-" + b"a" * 10000)
        self.assertEqual(self.pdf.analyze_pdf.call_count, 2)
        self.video.analyze_video.assert_not_called()

    def test_live_video_routes_canonical_id(self):
        def analyze(key, request, progress):
            self.assertEqual(key, "abcdefghijk")
            return Lesson(lesson_id=request.lesson_id, owner_scope="owner", revision="r", graph_revision="g",
                          analysis_version=self.config.analysis_version, language="en", source_type="youtube",
                          visuals=(), capabilities=(), warnings=(), coverage=0.5, video_id=key, duration_ms=100,
                          moments=(VideoMoment("m", 0, "estimate", "Mock observation", ("e",)),))

        self.video.analyze_video.side_effect = analyze
        worker = Pipeline.live(self.config, self.context, self.ports)
        self.assertEqual(worker.youtube("https://youtu.be/abcdefghijk?t=9")["video_id"], "abcdefghijk")
        self.pdf.analyze_pdf.assert_not_called()
        with self.assertRaises(InputValidationError):
            worker.youtube("https://example.com/watch?v=abcdefghijk")
        self.video.analyze_video.assert_called_once()

    def test_source_lesson_id_can_be_authorised_before_publication(self):
        worker = Pipeline.live(self.config, self.context, self.ports)
        self.assertEqual(worker._source_lesson_id("known"), "known")
        with self.assertRaises(AccessDeniedError):
            worker.pdf(b"%PDF-123", lesson_id="another")
        with self.assertRaises(AccessDeniedError):
            worker.youtube("https://youtu.be/abcdefghijk", lesson_id="another")
        self.pdf.analyze_pdf.assert_not_called()
        self.video.analyze_video.assert_not_called()
        with self.assertRaises(FeatureUnavailableError):
            Pipeline().pdf(b"%PDF-123", lesson_id="known")

    def test_live_question_and_practice_cannot_fall_back(self):
        worker = Pipeline.live(self.config, self.context, self.ports)
        lesson = {"lesson_id": "known", "owner_scope": "owner", "mode": "live", "schema_version": "2.1"}
        for function, args in ((worker.ask, ("b", "vertex")), (worker.practice, ("b",))):
            with self.assertRaises(FeatureUnavailableError):
                function(lesson, *args)
            with self.assertRaises(AccessDeniedError):
                function({**lesson, "owner_scope": "other"}, *args)
        with self.assertRaises(InputValidationError):
            Pipeline().ask(lesson, "b", "vertex")
        with self.assertRaises(InputValidationError):
            Pipeline().practice(lesson, "b")
