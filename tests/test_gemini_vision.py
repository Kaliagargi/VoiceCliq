"""Provider-independent tests for Gemini PDF vision, the PNG encoder and the human review queue.

A fake Gemini client is used: these verify request construction, schema conversion, box handling,
review gating and graph publication. They are NOT evidence of real OCR or vision accuracy
(see scripts/live_pdf.py and docs/evidence for live runs).
"""

import json
import struct
import tempfile
import unittest
import zlib
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

from pipeline import Pipeline
from pipeline.adapters.gemini_vision import GeminiPdfVision, crop_box
from pipeline.adapters.png import encode_rgb_png
from pipeline.config import PipelineConfig
from pipeline.contracts import Focus, PdfLocation, RequestContext
from pipeline.errors import ConfigurationError, InputValidationError, OutputValidationError
from pipeline.graph.access import LiveGraphAccess
from pipeline.graph.store import SQLiteGraphStore
from pipeline.live.pdf import CropRef, LivePdfAnalysis
from pipeline.ports import LivePorts, SourceRequest
from pipeline.reasoning.engine import ReasoningEngine
from pipeline.reasoning.intent import RuleIntentProvider
from pipeline.review.__main__ import main as review_main
from pipeline.review.queue import FileReviewQueue, candidate_key

SAMPLE = Path(__file__).resolve().parents[1] / "examples" / "curves.pdf"
CONFIG = PipelineConfig(mode="live")
CTX = RequestContext("owner", "session", ("lesson",), "en", "request")
REQUEST = SourceRequest("lesson", CTX, CONFIG)
CROP = CropRef(1, (0.1, 0.2, 0.5, 0.6), 2, 2, 6, bytes([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]))


class FakeModels:
    def __init__(self, respond):
        self.respond = respond
        self.requests = []

    def generate_content(self, *, model, contents, config):
        self.requests.append((model, contents, config))
        payload = self.respond(config["system_instruction"], contents)
        return SimpleNamespace(text=json.dumps(payload), usage_metadata=None)


def vision(respond):
    return GeminiPdfVision("test-vision", client=SimpleNamespace(models=FakeModels(respond)))


class PngTests(unittest.TestCase):
    def test_encodes_rows_with_stride(self):
        png = encode_rgb_png(2, 2, 6, CROP.pixels)
        self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"))
        width, height = struct.unpack(">II", png[16:24])
        self.assertEqual((width, height), (2, 2))
        start = png.index(b"IDAT") + 4
        length = struct.unpack(">I", png[start - 8:start - 4])[0]
        self.assertEqual(zlib.decompress(png[start:start + length]), b"\x00" + CROP.pixels[:6] + b"\x00" + CROP.pixels[6:])
        with self.assertRaises(ValueError):
            encode_rgb_png(2, 2, 5, CROP.pixels)


class GeminiVisionTests(unittest.TestCase):
    def test_response_schemas_have_no_length_or_range_constraints(self):
        """Live regression: Gemini rejected the schemas ('too many states') because of maxItems/minItems."""
        from pipeline.adapters.gemini_vision import FIGURE_SCHEMA, OCR_SCHEMA
        text = json.dumps([OCR_SCHEMA, FIGURE_SCHEMA])
        for keyword in ("maxItems", "minItems", "minimum", "maximum", "maxLength", "pattern", "format"):
            self.assertNotIn(keyword, text)

    def test_long_model_lists_are_bounded_in_code(self):
        candidate = vision(lambda *a: {"description": "d", "labels": [f"L{i}" for i in range(300)], "axes": ["a"] * 30,
                                       "series": [], "series_units": [], "arrows": [], "cells": []}).inspect(CROP, "", (), REQUEST)
        self.assertEqual((len(candidate.labels), len(candidate.axes)), (100, 10))

    def test_box_conversion_and_validation(self):
        self.assertEqual(crop_box([100, 200, 300, 900]), (0.2, 0.1, 0.9, 0.3))
        self.assertEqual(crop_box([-5, 0, 1200, 1000]), (0.0, 0.0, 1.0, 1.0))
        for bad in ([1, 2, 3], [500, 500, 400, 600], "box", [0, 0, 1000, None]):
            with self.assertRaises(OutputValidationError):
                crop_box(bad)

    def test_ocr_returns_proposed_spans_and_sends_the_crop_image(self):
        adapter = vision(lambda instruction, contents: {"lines": [
            {"text": "y = -2x^2 + 3", "box_2d": [100, 50, 200, 950]}, {"text": "  ", "box_2d": [0, 0, 10, 10]}]})
        spans = adapter.extract(CROP, REQUEST)
        self.assertEqual(len(spans), 1)
        self.assertEqual((spans[0].text, spans[0].method, spans[0].review), ("y = -2x^2 + 3", "ocr", "proposed"))
        self.assertEqual(spans[0].box, (0.05, 0.1, 0.95, 0.2))
        part = adapter._client.models.requests[0][1][0]
        self.assertEqual(part.inline_data.mime_type, "image/png")
        self.assertTrue(part.inline_data.data.startswith(b"\x89PNG"))
        self.assertEqual(adapter.calls[0].kind, "ocr")

    def test_figure_candidate_conversion(self):
        def respond(instruction, contents):
            context = json.loads(contents[1].split("Context: ", 1)[1])
            self.assertEqual(context["nearby_page_text"], ["h(t) = 4t"])
            return {"description": "A table of mass.", "labels": ["h", "h", ""], "axes": [], "series": [{"label": "h", "style": "dotted"}],
                    "series_units": [], "arrows": [], "cells": [
                        {"row": 0, "column": 0, "text": "mass", "unit": "kg", "row_header": False, "column_header": True, "box_2d": [0, 0, 500, 1000]},
                        {"row": 1, "column": 0, "text": "", "row_header": False, "column_header": False, "box_2d": [500, 0, 1000, 1000]}]}
        candidate = vision(respond).inspect(CROP, "", ("h(t) = 4t",), REQUEST)
        self.assertEqual(candidate.labels, ("h",))
        self.assertEqual(candidate.series, (("h", "dotted"),))
        self.assertEqual([(c.text, c.unit, c.column_header) for c in candidate.cells], [("mass", "kg", True), ("", None, False)])

    def test_configuration_and_budget(self):
        with self.assertRaises(ConfigurationError):
            GeminiPdfVision("", client=SimpleNamespace(models=FakeModels(lambda *a: {})))
        adapter = GeminiPdfVision("m", client=SimpleNamespace(models=FakeModels(lambda *a: {"lines": []})), max_calls=1)
        adapter.extract(CROP, REQUEST)
        with self.assertRaises(Exception):
            adapter.extract(CROP, REQUEST)
        with self.assertRaises(OutputValidationError):
            vision(lambda *a: {"lines": "x"}).extract(CROP, REQUEST)


class ReviewQueueTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def test_pending_until_a_person_decides(self):
        queue = FileReviewQueue(self.tmp.name)
        span = vision(lambda *a: {"lines": [{"text": "x = 2", "box_2d": [0, 0, 500, 500]}]}).extract(CROP, REQUEST)[0]
        before = queue.version
        self.assertFalse(queue.approve(span, CROP, REQUEST))
        pending = queue.pending()
        self.assertEqual(len(pending), 1)
        self.assertEqual(pending[0]["candidate"]["text"], "x = 2")
        self.assertTrue((queue.pending_dir / pending[0]["image"]).read_bytes().startswith(b"\x89PNG"))
        with self.assertRaises(InputValidationError):
            queue.decide([pending[0]["key"]], "approved", "")
        with self.assertRaises(InputValidationError):
            queue.decide(["unknown"], "approved", "tester")
        self.assertEqual(review_main(["approve", pending[0]["key"], "--reviewer", "tester", "--root", self.tmp.name]), 0)
        reloaded = FileReviewQueue(self.tmp.name)
        self.assertNotEqual(reloaded.version, before)
        self.assertTrue(reloaded.approve(span, CROP, REQUEST))
        self.assertEqual(reloaded.pending(), [])
        changed = CropRef(1, CROP.box, 2, 2, 6, bytes(12))
        self.assertNotEqual(candidate_key(span, changed), pending[0]["key"])  # different pixels, new review


class HumanReviewedPdfWiringTests(unittest.TestCase):
    """MOCK wiring: canned vision output on the real bundled PDF through LivePdfAnalysis and reasoning."""

    def test_unreviewed_then_reviewed_publication(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        store = SQLiteGraphStore()
        self.addCleanup(store.close)

        def respond(instruction, contents):
            return {"description": "Two parabolas share a minimum.", "labels": ["f", "g"], "axes": [],
                    "series": [{"label": "f", "style": "solid"}, {"label": "g", "style": "dashed"}],
                    "series_units": [{"label": "f", "unit": "unitless"}, {"label": "g", "unit": "unitless"}],
                    "arrows": [], "cells": []}

        model = vision(respond)

        def run(lesson_id):
            queue = FileReviewQueue(tmp.name)
            adapter = LivePdfAnalysis(store, vision=model, reviewer=queue, provider_version=model.version,
                                      review_version=queue.version)
            engine = ReasoningEngine(store, RuleIntentProvider(), CONFIG)
            access = LiveGraphAccess(store)
            ctx = RequestContext("owner", "session", (lesson_id,), "en", "request")
            ai = Pipeline.live(CONFIG, ctx, LivePorts(adapter, Mock(), reasoning=engine, retrieval=access, evidence=access))
            return ai, ai.pdf(SAMPLE, lesson_id=lesson_id), queue

        ai, lesson, queue = run("lesson")
        self.assertTrue(any("awaiting review" in w for w in lesson["warnings"]))
        self.assertFalse(any("dashed curve in shared figure" in (b.get("description") or "") for b in lesson["pages"][0]["blocks"]))
        keys = [item["key"] for item in queue.pending()]
        self.assertTrue(keys)
        queue.decide(keys, "approved", "tester")

        ai, lesson, _ = run("lesson")
        block = next(b for b in lesson["pages"][0]["blocks"] if "dashed curve in shared figure" in (b.get("description") or ""))
        focus = Focus("lesson", lesson["revision"], block["id"], PdfLocation(1, block["id"]), 0, block["visual_id"], 3)
        answer = ai.ask_detailed(focus, "How much higher is this one than the solid one?", "session", "turn")
        self.assertEqual(answer.status, "answered")
        self.assertIn("4 units higher", answer.answer)


if __name__ == "__main__":
    unittest.main()
