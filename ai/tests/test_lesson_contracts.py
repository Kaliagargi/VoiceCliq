import json
import unittest
from dataclasses import replace

from pipeline.contracts import (
    Lesson, PdfBlock, PdfPage, QuadraticCoefficients, SkippedObservation, VideoMoment, Visual, record_dict,
)
from pipeline.errors import InputValidationError


class LessonTests(unittest.TestCase):
    def setUp(self):
        self.visual = Visual("v", "function", "verified", ("e",), "(x-2)^2-3",
                             QuadraticCoefficients(1, 2, -3), (0, 4), 1)
        self.block = PdfBlock("b", "figure", ("e",), description="curve", visual_id="v")
        self.moment = VideoMoment("m", 0, "provider_estimate", "curve", ("e",), "v", 50)
        self.common = dict(lesson_id="l", owner_scope="owner", revision="r", graph_revision="g",
                           analysis_version="v2", language="en", visuals=(self.visual,),
                           capabilities=("read",), warnings=(), coverage=0.5)

    def test_coefficients_and_visual(self):
        self.assertEqual(self.visual.coefficients.k, -3)
        with self.assertRaises(InputValidationError):
            QuadraticCoefficients(0, 2, -3)
        with self.assertRaises(InputValidationError):
            replace(self.visual, evidence_ids=())
        with self.assertRaises(InputValidationError):
            replace(self.visual, x_range=(4, 0))
        with self.assertRaises(InputValidationError):
            replace(self.visual, step=-1)

    def test_block_and_page(self):
        self.assertEqual(PdfPage(1, (self.block,)).blocks[0].id, "b")
        with self.assertRaises(InputValidationError):
            PdfBlock("b", "text")
        with self.assertRaises(InputValidationError):
            PdfPage(0, (self.block,))
        with self.assertRaises(InputValidationError):
            PdfPage(1, ())

    def test_moment_and_skipped(self):
        self.assertEqual(self.moment.observed_ms, 0)
        self.assertEqual(SkippedObservation("s", "already spoken").reason, "already spoken")
        with self.assertRaises(InputValidationError):
            replace(self.moment, evidence_ids=())
        with self.assertRaises(InputValidationError):
            replace(self.moment, end_ms=-1)
        with self.assertRaises(InputValidationError):
            SkippedObservation("s", "")

    def test_pdf_lesson_and_serialization(self):
        lesson = Lesson(**self.common, source_type="pdf", pages=(PdfPage(1, (self.block,)),))
        result = json.loads(json.dumps(lesson.to_dict()))
        self.assertEqual((result["schema_version"], result["mode"], result["page_count"]), ("2.1", "live", 1))
        self.assertEqual(result["pages"][0]["blocks"][0]["visual_id"], "v")
        self.assertNotIn("moments", result)
        for changes in ({"pages": (PdfPage(2, (self.block,)),)}, {"visuals": ()},
                        {"pages": (PdfPage(1, (self.block, self.block)),)}, {"coverage": 1.1},
                        {"visuals": (self.visual, self.visual)}, {"video_id": "abcdefghijk"}):
            with self.subTest(changes=changes), self.assertRaises(InputValidationError):
                replace(lesson, **changes)

    def test_video_lesson_and_serialization(self):
        lesson = Lesson(**self.common, source_type="youtube", video_id="abcdefghijk", duration_ms=100,
                        moments=(self.moment,), skipped=(SkippedObservation("s", "duplicate"),))
        result = lesson.to_dict()
        self.assertEqual(result["moments"][0]["schedule"]["policy"], "pause_video")
        self.assertNotIn("pages", result)
        for changes in ({"duration_ms": 50, "moments": (replace(self.moment, end_ms=51),)},
                        {"video_id": "bad"}, {"duration_ms": True},
                        {"skipped": (SkippedObservation("m", "duplicate"),)},
                        {"moments": (replace(self.moment, id="next", observed_ms=40), self.moment)}):
            with self.subTest(changes=changes), self.assertRaises(InputValidationError):
                replace(lesson, **changes)

    def test_absent_optional_fields_are_not_null_visual_references(self):
        pdf = Lesson(**self.common, source_type="pdf", pages=(PdfPage(1, (PdfBlock("text", "text", text="Readable"),)),))
        block = pdf.to_dict()["pages"][0]["blocks"][0]
        self.assertNotIn("visual_id", block)
        self.assertNotIn("description", block)
        video = Lesson(**self.common, source_type="youtube", video_id="abcdefghijk", duration_ms=100,
                       moments=(replace(self.moment, visual_id=None, end_ms=None),))
        moment = video.to_dict()["moments"][0]
        self.assertNotIn("visual_id", moment)
        self.assertNotIn("end_ms", moment)
        self.assertEqual(moment["category"], "text")

    def test_verified_silence_schedule_requires_safe_timing(self):
        automatic = replace(self.moment, schedule_policy="verified_silence", schedule_start_ms=100,
                            gap_end_ms=850, estimated_speech_ms=500)
        lesson = Lesson(**self.common, source_type="youtube", video_id="abcdefghijk", duration_ms=1000,
                        moments=(automatic,))
        serialized = lesson.to_dict()["moments"][0]
        self.assertEqual(Lesson.from_record(record_dict(lesson)), lesson)
        self.assertEqual(serialized["decision"], "automatic")
        self.assertEqual(serialized["schedule"], {"start_ms": 100, "policy": "verified_silence",
                                                  "gap_end_ms": 850, "estimated_speech_ms": 500})
        for changes in ({"schedule_start_ms": None}, {"gap_end_ms": None},
                        {"estimated_speech_ms": 750}, {"schedule_policy": "pause_video"},
                        {"schedule_start_ms": -1}):
            with self.subTest(changes=changes), self.assertRaises(InputValidationError):
                replace(automatic, **changes)
        with self.assertRaises(InputValidationError):
            replace(lesson, duration_ms=500)
        manual = replace(self.moment, schedule_policy="on_demand", estimated_speech_ms=500)
        self.assertEqual(replace(lesson, moments=(manual,)).to_dict()["moments"][0]["decision"], "on_demand")
