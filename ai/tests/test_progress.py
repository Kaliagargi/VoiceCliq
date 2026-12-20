import unittest

from pipeline.errors import ConfigurationError, OutputValidationError
from pipeline.progress import StageReporter


class ProgressTests(unittest.TestCase):
    def test_valid_stage_callback_and_log(self):
        events = []
        reporter = StageReporter(events.append)
        with self.assertLogs("pipeline.progress", "INFO") as captured:
            reporter("validate_lesson")
        self.assertEqual(events, ["validate_lesson"])
        self.assertEqual(captured.records[0].pipeline_stage, "validate_lesson")
        self.assertEqual(captured.records[0].getMessage(), "pipeline_stage")
        StageReporter()("extract_native_text")

    def test_invalid_callback_and_stages(self):
        with self.assertRaises(ConfigurationError):
            StageReporter("not-a-callback")
        events = []
        reporter = StageReporter(events.append)
        for stage in (None, "", "Raw learner question", "x" * 65):
            with self.subTest(stage=stage), self.assertRaises(OutputValidationError):
                reporter(stage)
        self.assertEqual(events, [])

    def test_callback_failure_propagates(self):
        def broken(stage):
            raise RuntimeError("callback failed")

        with self.assertRaises(RuntimeError):
            StageReporter(broken)("validate_lesson")
