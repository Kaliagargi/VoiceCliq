import unittest
from unittest.mock import Mock

from pipeline.config import PipelineConfig
from pipeline.contracts import Lesson, PdfBlock, PdfPage, RequestContext, VideoMoment
from pipeline.errors import InputValidationError, OutputValidationError, ProviderError, ProviderTimeoutError
from pipeline.ports import LivePorts, SourceRequest
from pipeline.worker import run_live


class LiveWorkerTests(unittest.TestCase):
    def setUp(self):
        self.context = RequestContext("owner", "s", (), "en", "request")
        self.request = SourceRequest("lesson", self.context, PipelineConfig(mode="live"))
        self.pdf = Mock()
        self.video = Mock()
        self.ports = LivePorts(self.pdf, self.video)
        self.stage = Mock()
        self.common = dict(lesson_id="lesson", owner_scope="owner", revision="rev", graph_revision="g",
                           analysis_version=self.request.config.analysis_version, language="en", visuals=(),
                           capabilities=("read",), warnings=(), coverage=0.5)

    def test_pdf_dispatch_and_completion(self):
        self.pdf.analyze_pdf.return_value = Lesson(**self.common, source_type="pdf",
                                                  pages=(PdfPage(1, (PdfBlock("b", "text", text="native"),)),))
        with self.assertLogs("pipeline.worker", "INFO") as captured:
            result = run_live("pdf", b"%PDF-example", self.request, self.ports, self.stage)
        self.pdf.analyze_pdf.assert_called_once_with(b"%PDF-example", self.request, self.stage)
        self.video.analyze_video.assert_not_called()
        self.assertEqual(result["mode"], "live")
        self.assertEqual(result["schema_version"], "2.1")
        self.assertEqual([call.args[0] for call in self.stage.call_args_list], ["analyze_pdf", "validate_lesson"])
        self.assertEqual(captured.records[-1].getMessage(), "pipeline_completed")

    def test_video_dispatch(self):
        self.video.analyze_video.return_value = Lesson(**self.common, source_type="youtube", video_id="abcdefghijk",
                                                      duration_ms=10, moments=(VideoMoment("m", 0, "estimate", "curve", ("e",)),))
        result = run_live("youtube", "abcdefghijk", self.request, self.ports, self.stage)
        self.assertEqual(result["video_id"], "abcdefghijk")
        self.video.analyze_video.assert_called_once()
        self.pdf.analyze_pdf.assert_not_called()

    def test_provider_failures_are_typed_without_fallback(self):
        for original, expected in ((TimeoutError("private detail"), ProviderTimeoutError),
                                   (RuntimeError("private detail"), ProviderError),
                                   (InputValidationError("invalid PDF"), InputValidationError)):
            with self.subTest(expected=expected):
                self.pdf.analyze_pdf.side_effect = original
                with self.assertLogs("pipeline.worker", "WARNING") as captured, self.assertRaises(expected):
                    run_live("pdf", b"%PDF-example", self.request, self.ports, self.stage)
                self.assertEqual(captured.records[-1].getMessage(), "pipeline_failed")
                self.assertNotIn("private detail", str(captured.output))
        self.video.analyze_video.assert_not_called()

    def test_invalid_source_and_output(self):
        with self.assertRaises(InputValidationError):
            run_live("pdf", b"bad", self.request, self.ports, self.stage)
        with self.assertRaises(InputValidationError):
            run_live("youtube", "bad", self.request, self.ports, self.stage)
        self.pdf.analyze_pdf.assert_not_called()
        self.video.analyze_video.assert_not_called()
        self.pdf.analyze_pdf.return_value = {"schema_version": "2.0", "mode": "prepared"}
        with self.assertLogs("pipeline.worker", "WARNING"), self.assertRaises(OutputValidationError):
            run_live("pdf", b"%PDF-example", self.request, self.ports, self.stage)
