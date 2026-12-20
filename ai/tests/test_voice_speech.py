import asyncio
import unittest

from pipeline.config import PipelineConfig
from pipeline.contracts import Answer, EvidenceLink, PdfLocation, RequestContext
from pipeline.errors import InputValidationError
from pipeline.voice.speech import SpeechPreferences, render_spoken, synthesise


class SpeechRenderingTests(unittest.TestCase):
    def test_grounded_spoken_text_and_optional_derivation(self):
        answer = Answer("t", "answered", "4", "Four units higher.", False,
                        (EvidenceLink("e", PdfLocation(1, "b"), "r"),), ("2 - (-2) = 4",), "r")
        self.assertEqual(render_spoken(answer), "Four units higher.")
        detailed = render_spoken(answer, SpeechPreferences(True))
        self.assertIn("Calculation", detailed)
        self.assertIn("negative 2", detailed)
        cancelled = Answer("x", "cancelled", None, None, True, (), (), "r")
        self.assertIsNone(render_spoken(cancelled))
        clarification = Answer("q", "clarify", None, None, True, (), (), "r", "Which curve?")
        self.assertEqual(render_spoken(clarification), "Which curve?")
        with self.assertRaises(InputValidationError):
            SpeechPreferences(1)


class SynthesisTests(unittest.IsolatedAsyncioTestCase):
    async def test_text_fallback_and_bounded_adapter(self):
        context = RequestContext("owner", "session", ("l",), "en", "r")
        config = PipelineConfig()
        fallback = await synthesise("Four.", "standard", context, config)
        self.assertEqual((fallback.text, fallback.audio, fallback.fallback_reason), ("Four.", None, "client_speech"))
        class Provider:
            async def synthesise(self, text, voice, context, config):
                self.text = text
                yield b"abc"
                yield b"def"
        provider = Provider()
        result = await synthesise("Four.", "standard", context, config, provider, max_audio_bytes=6)
        self.assertEqual(result.audio, b"abcdef")
        self.assertEqual(provider.text, "Four.")
        overflow = await synthesise("Four.", "standard", context, config, provider, max_audio_bytes=5)
        self.assertEqual(overflow.fallback_reason, "audio_budget_exceeded")
        self.assertIsNone(overflow.audio)

    async def test_provider_failures_and_cancellation(self):
        context = RequestContext("owner", "session", ("l",), "en", "r")
        class Broken:
            async def synthesise(self, *args):
                raise TimeoutError("private")
                yield b"unused"
        result = await synthesise("Four.", "standard", context, PipelineConfig(), Broken())
        self.assertEqual(result.fallback_reason, "provider_timeout")
        self.assertEqual(result.text, "Four.")
        started = asyncio.Event()
        closed = asyncio.Event()
        class Slow:
            async def synthesise(self, *args):
                try:
                    started.set()
                    await asyncio.sleep(30)
                    yield b"late"
                finally:
                    closed.set()
        task = asyncio.create_task(synthesise("Four.", "standard", context, PipelineConfig(), Slow()))
        await started.wait()
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assertTrue(closed.is_set())
