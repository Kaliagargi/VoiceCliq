"""Provider-independent tests for Gemini speech synthesis: request shape, WAV wrapping, caching, fallbacks and
speakable maths. A fake client is used, so these do NOT judge voice quality (see scripts/probe_tts.py)."""

import asyncio
import io
import tempfile
import unittest
import wave
from types import SimpleNamespace
from unittest.mock import Mock

from pipeline import Pipeline
from pipeline.adapters.gemini_tts import GeminiSpeechSynthesis, pcm_to_wav
from pipeline.config import PipelineConfig
from pipeline.contracts import RequestContext
from pipeline.errors import ConfigurationError
from pipeline.ports import LivePorts
from pipeline.voice.speech import speakable

CONFIG = PipelineConfig(mode="live")
CTX = RequestContext("owner", "session", ("lesson",), "en", "request")
PCM = b"\x00\x01" * 24_000  # one second at 24 kHz


class FakeModels:
    def __init__(self, fail=None):
        self.requests, self.fail = [], fail

    def generate_content(self, *, model, contents, config):
        self.requests.append((model, contents, config))
        if self.fail:
            raise self.fail
        part = SimpleNamespace(inline_data=SimpleNamespace(data=PCM, mime_type="audio/L16;codec=pcm;rate=24000"))
        return SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=[part]))])


class GeminiTtsTests(unittest.TestCase):
    def test_wav_request_and_cache(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        models = FakeModels()
        tts = GeminiSpeechSynthesis("tts-model", client=SimpleNamespace(models=models), cache_dir=tmp.name)
        data = tts.wav("At x equals 2, the value is 8.", "Kore")
        with wave.open(io.BytesIO(data)) as audio:
            self.assertEqual((audio.getframerate(), audio.getnchannels(), audio.getnframes()), (24_000, 1, 24_000))
        model, contents, config = models.requests[0]
        self.assertEqual((model, contents), ("tts-model", "At x equals 2, the value is 8."))  # only the text is sent
        self.assertEqual(config["response_modalities"], ["AUDIO"])
        self.assertEqual(config["speech_config"]["voice_config"]["prebuilt_voice_config"]["voice_name"], "Kore")
        self.assertEqual(tts.wav("At x equals 2, the value is 8.", "Kore"), data)
        self.assertEqual(len(models.requests), 1)  # cached
        self.assertEqual([c.cached for c in tts.calls], [False, True])
        with self.assertRaises(ConfigurationError):
            GeminiSpeechSynthesis("", client=SimpleNamespace(models=models))

    def test_pipeline_speak_and_text_fallback(self):
        tts = GeminiSpeechSynthesis("tts-model", client=SimpleNamespace(models=FakeModels()))
        ai = Pipeline.live(CONFIG, CTX, LivePorts(Mock(), Mock(), synthesis=tts))
        out = asyncio.run(ai.speak("What is the value of solid curve p(x) at x = -5?", "Kore"))
        self.assertEqual(out.text, "What is the value of solid curve p of x at x equals negative 5?")
        self.assertTrue(out.audio.startswith(b"RIFF"))
        broken = GeminiSpeechSynthesis("tts-model", client=SimpleNamespace(models=FakeModels(fail=RuntimeError("down"))))
        ai = Pipeline.live(CONFIG, CTX, LivePorts(Mock(), Mock(), synthesis=broken))
        out = asyncio.run(ai.speak("Hello", "Kore"))
        self.assertIsNone(out.audio)  # the text is still returned for the device voice
        self.assertEqual(out.fallback_reason, "provider_error")

    def test_speakable(self):
        cases = {"y = x^2 - 4 crosses the x-axis at -2 and 2": "y equals x squared minus 4 crosses the x-axis at negative 2 and 2",
                 "Height (m) is 8": "Height, m, is 8",
                 "What is the Height for Time 2 s?": "What is the Height for Time 2 s?"}
        for text, spoken in cases.items():
            self.assertEqual(speakable(text), spoken)
        self.assertTrue(pcm_to_wav(b"\x00\x00").startswith(b"RIFF"))


if __name__ == "__main__":
    unittest.main()
