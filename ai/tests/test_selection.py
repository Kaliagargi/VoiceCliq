import json
import unittest

from pipeline import Pipeline
from pipeline.errors import InputValidationError
from pipeline.providers import ROOT


class SelectionTests(unittest.TestCase):
    def test_legacy_seed_with_partial_pages_still_resolves(self):
        lesson = json.loads((ROOT / "contracts/pdf.json").read_text())
        item, location = Pipeline._resolve(lesson, "p9_e8_1")
        self.assertEqual(item["visual_id"], "curve_1")
        self.assertEqual(location, {"page": 9, "block_id": "p9_e8_1"})

    def test_video_zero_time_and_invalid_selection(self):
        lesson = {"source_type": "youtube", "moments": [{"id": "m", "observed_ms": 0}]}
        self.assertEqual(Pipeline._resolve(lesson, "m")[1], {"time_ms": 0})
        for invalid, item in ((None, "m"), ({"source_type": "unknown"}, "m"),
                              (lesson, ""), (lesson, "missing"),
                              ({"source_type": "youtube", "moments": [lesson["moments"][0]] * 2}, "m"),
                              ({"source_type": "youtube", "moments": [{"id": "m", "observed_ms": True}]}, "m"),
                              ({"source_type": "pdf", "pages": [{"page": 0, "blocks": [{"id": "m"}]}]}, "m"),
                              ({"source_type": "pdf", "pages": []}, "m")):
            with self.subTest(lesson=invalid, item=item), self.assertRaises(InputValidationError):
                Pipeline._resolve(invalid, item)
