import copy
import json
import unittest

from pipeline import Pipeline
from pipeline.config import PipelineConfig
from pipeline.errors import ConfigurationError, InputValidationError, OutputValidationError
from pipeline.providers import ROOT, Prepared
from pipeline.validation import validate_prepared_lesson
from pipeline.worker import run


class OutputValidationTests(unittest.TestCase):
    def test_baseline_contracts(self):
        for kind in ("pdf", "youtube"):
            fixture = json.loads((ROOT / f"contracts/runtime_{kind}.json").read_text())
            validate_prepared_lesson(fixture)

    def test_pdf_invalid_shape_and_references(self):
        fixture = Pipeline().pdf(ROOT / "examples/curves.pdf")
        cases = []
        broken = copy.deepcopy(fixture)
        broken["pages"][0]["page"] = True
        cases.append(broken)
        broken = copy.deepcopy(fixture)
        broken["pages"][0]["blocks"][1]["visual_id"] = "missing"
        cases.append(broken)
        broken = copy.deepcopy(fixture)
        broken["pages"][0]["blocks"].append(broken["pages"][0]["blocks"][0])
        cases.append(broken)
        broken = copy.deepcopy(fixture)
        broken["visuals"][0]["coefficients"]["a"] = float("nan")
        cases.append(broken)
        for lesson in cases:
            with self.assertRaises(OutputValidationError):
                validate_prepared_lesson(lesson)

    def test_video_invalid_schedule_and_skip(self):
        fixture = Pipeline().youtube("https://youtu.be/OU3XJsNX6HI")
        broken = copy.deepcopy(fixture)
        broken["moments"][0]["schedule"]["start_ms"] = 0
        with self.assertRaises(OutputValidationError):
            validate_prepared_lesson(broken)
        broken = copy.deepcopy(fixture)
        broken["skipped"][0]["id"] = broken["moments"][0]["id"]
        with self.assertRaises(OutputValidationError):
            validate_prepared_lesson(broken)

    def test_worker_rejects_invalid_provider_output(self):
        class Duplicate(Prepared):
            def inspect_page(self, data, page):
                return [{"id": "p1_text", "kind": "text", "text": "Duplicate"}]

        with self.assertRaises(OutputValidationError):
            Pipeline(Duplicate()).pdf(ROOT / "examples/curves.pdf")

    def test_prepared_worker_rejects_live_config_and_wrong_source(self):
        with self.assertRaises(ConfigurationError):
            run("l", "youtube", "abcdefghijk", Prepared(), lambda stage: None, config=PipelineConfig(mode="live"))
        with self.assertRaises(InputValidationError):
            run("l", "pdf", "not-bytes", Prepared(), lambda stage: None)
