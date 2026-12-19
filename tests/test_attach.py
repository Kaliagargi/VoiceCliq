import unittest

from pipeline.errors import OutputValidationError
from pipeline.worker import attach


class AttachTests(unittest.TestCase):
    def test_match_preserves_first_source_and_all_item_references(self):
        visual = {"id": "v", "kind": "function", "review_status": "verified", "coefficients": {"a": 1}}
        visuals = {}
        first, second = {"visual": visual}, {"visual": visual}
        attach(first, visuals, "source_block_id", "b1")
        attach(second, visuals, "source_block_id", "b2")
        self.assertEqual(first["visual_id"], "v")
        self.assertEqual(second["visual_id"], "v")
        self.assertEqual(visuals["v"]["source_block_id"], "b1")
        visual["coefficients"]["a"] = 2
        self.assertEqual(visuals["v"]["coefficients"]["a"], 1)
        with self.assertRaises(OutputValidationError):
            attach({"visual": visual}, visuals, "source_block_id", "b3")

    def test_invalid_and_unclear_visuals(self):
        visuals = {}
        record = {"visual": {"id": "v", "review_status": "proposed"}, "visual_id": "unverified"}
        attach(record, visuals, "source_block_id", "b")
        self.assertEqual(record, {"review_status": "unclear"})
        self.assertEqual(visuals, {})
        attach({}, visuals, "source_block_id", "b")
        for visual in ("invalid", {"review_status": "verified"}):
            with self.subTest(visual=visual), self.assertRaises(OutputValidationError):
                attach({"visual": visual}, visuals, "source_block_id", "b")
