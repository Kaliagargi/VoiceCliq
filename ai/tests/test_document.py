import unittest

from pipeline.errors import OutputValidationError
from pipeline.providers import Prepared, ROOT
from pipeline.worker import document


class DocumentTests(unittest.TestCase):
    def test_provider_output_not_mutated(self):
        visual = {"id": "v", "kind": "graph", "review_status": "verified"}
        block = {"id": "custom", "kind": "figure", "description": "custom graph", "visual": visual}

        class Provider(Prepared):
            def inspect_page(self, data, page):
                page["text"] = "changed"
                return [block]

        stages = []
        lesson = document((ROOT / "examples/curves.pdf").read_bytes(), Provider(), stages.append)
        self.assertIn("visual", block)
        self.assertIn("shared minimum", lesson["pages"][0]["blocks"][0]["text"])
        self.assertEqual(lesson["pages"][0]["blocks"][1]["visual_id"], "v")
        self.assertEqual(stages, ["extract_native_text", "inspect_figures_and_scans"])

    def test_malformed_provider_blocks(self):
        data = (ROOT / "examples/curves.pdf").read_bytes()
        for result in (None, ["bad"], [{"kind": "figure"}], [{"id": " "}]):
            class Provider(Prepared):
                def inspect_page(self, data, page):
                    return result

            with self.subTest(result=result), self.assertRaises(OutputValidationError):
                document(data, Provider(), lambda stage: None)
