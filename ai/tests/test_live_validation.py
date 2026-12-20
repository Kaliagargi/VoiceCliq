import unittest
from dataclasses import replace

from pipeline.config import PipelineConfig
from pipeline.contracts import Lesson, PdfBlock, PdfPage, RequestContext, VideoMoment
from pipeline.errors import OutputValidationError
from pipeline.ports import SourceRequest
from pipeline.validation import validate_live_lesson


class LiveValidationTests(unittest.TestCase):
    def setUp(self):
        self.config = PipelineConfig(mode="live", max_pdf_pages=1, max_page_chars=8, max_video_ms=100)
        self.request = SourceRequest("lesson", RequestContext("owner", "s", (), "en", "r"), self.config)
        self.common = dict(lesson_id="lesson", owner_scope="owner", revision="r", graph_revision="g",
                           analysis_version=self.config.analysis_version, language="en", visuals=(),
                           capabilities=(), warnings=(), coverage=0)

    def test_pdf_binding_and_limits(self):
        page = PdfPage(1, (PdfBlock("b", "text", text="abcd"),))
        lesson = Lesson(**self.common, source_type="pdf", pages=(page,))
        validate_live_lesson(lesson, self.request, "pdf")
        for changes in ({"owner_scope": "other"}, {"lesson_id": "other"}, {"language": "fr"},
                        {"analysis_version": "other"}, {"pages": (page, PdfPage(2, (PdfBlock("c", "text", text="hi"),)))},
                        {"pages": (PdfPage(1, (PdfBlock("b", "text", text="too much text"),)),)}):
            with self.subTest(changes=changes), self.assertRaises(OutputValidationError):
                validate_live_lesson(replace(lesson, **changes), self.request, "pdf")
        with self.assertRaises(OutputValidationError):
            validate_live_lesson({}, self.request, "pdf")

    def test_video_binding_and_limits(self):
        lesson = Lesson(**self.common, source_type="youtube", video_id="abcdefghijk", duration_ms=100,
                        moments=(VideoMoment("m", 0, "estimate", "curve", ("e",)),))
        validate_live_lesson(lesson, self.request, "youtube", "abcdefghijk")
        for source_type, video_id, duration in (("youtube", "ZYXWVUTSRQP", 100), ("youtube", "abcdefghijk", 101),
                                                ("pdf", None, 100)):
            with self.subTest(source_type=source_type, video_id=video_id, duration=duration), self.assertRaises(OutputValidationError):
                validate_live_lesson(replace(lesson, duration_ms=duration), self.request, source_type, video_id)
