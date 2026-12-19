import unittest

from pipeline.config import PipelineConfig, MAX_PDF_BYTES
from pipeline.errors import ConfigurationError, PipelineError


class ConfigTests(unittest.TestCase):
    def test_defaults_and_explicit_mode(self):
        self.assertEqual(PipelineConfig().mode, "prepared")
        self.assertEqual(PipelineConfig().max_pdf_bytes, MAX_PDF_BYTES)
        self.assertEqual(PipelineConfig(mode="live", pdf_model="custom").pdf_model, "custom")
        with self.assertRaises(ConfigurationError):
            PipelineConfig(mode="unknown")

    def test_config_validation(self):
        for kwargs in (
            {"analysis_version": " "}, {"pdf_model": ""}, {"max_pdf_bytes": 0},
            {"max_video_ms": True}, {"max_plan_steps": -1}, {"provider_timeout_seconds": 1.5},
        ):
            with self.subTest(kwargs=kwargs), self.assertRaises(ConfigurationError):
                PipelineConfig(**kwargs)

    def test_environment(self):
        config = PipelineConfig.from_env({
            "DRISHTIAI_MODE": "live", "DRISHTIAI_MAX_PDF_PAGES": "7",
            "DRISHTIAI_PDF_MODEL": "model-1", "DRISHTIAI_VIDEO_MODEL": "",
            "AWS_SECRET_ACCESS_KEY": "unused-test-value",
        })
        self.assertEqual((config.mode, config.max_pdf_pages, config.pdf_model), ("live", 7, "model-1"))
        self.assertIsNone(config.video_model)
        with self.assertRaises(ConfigurationError):
            PipelineConfig.from_env({"DRISHTIAI_MAX_VIDEO_MS": "bad"})
        self.assertEqual(PipelineConfig.from_env({}), PipelineConfig())

    def test_error_compatibility(self):
        self.assertIsInstance(ConfigurationError("invalid"), PipelineError)
        self.assertIsInstance(ConfigurationError("invalid"), ValueError)
