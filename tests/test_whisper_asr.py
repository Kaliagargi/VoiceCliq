"""Provider-independent tests for the faster-whisper adapter and speech metrics.

A fake Whisper model is used: these verify streaming, segment schema, timestamps and cleanup,
NOT recognition quality. Real recognition is tested in tests_live/test_live_voice.py.
"""

import asyncio
import unittest
from types import SimpleNamespace

from pipeline.adapters.whisper_asr import WhisperStreamingASR, build_prompt
from pipeline.config import PipelineConfig
from pipeline.contracts import AudioSpec, RequestContext
from pipeline.errors import ConfigurationError
from pipeline.evaluation.metrics import normalise_words, word_error_rate
from pipeline.voice.asr import decode_segment

CTX = RequestContext("owner", "session", ("lesson",), "en", "request")


class FakeWhisper:
    def __init__(self, text="what is f at negative two"):
        self.text = text
        self.calls = []

    def transcribe(self, audio, **options):
        self.calls.append((len(audio), options))
        seconds = len(audio) / 16000
        return iter([SimpleNamespace(start=0.0, end=seconds + 5, text=" " + self.text)]), None


async def frames(count, size=3200):
    for _ in range(count):
        yield b"\x01\x00" * (size // 2)
        await asyncio.sleep(0)


class WhisperAdapterTests(unittest.IsolatedAsyncioTestCase):
    async def collect(self, adapter, count):
        return [item async for item in adapter.transcribe_stream(frames(count), AudioSpec(), ("solid curve",), CTX, PipelineConfig())]

    async def test_partials_then_bounded_final_segments(self):
        model = FakeWhisper()
        adapter = WhisperStreamingASR("small", whisper_model=model, partial_interval_ms=500)
        items = await self.collect(adapter, 30)  # 3 s of audio
        finals = [item for item in items if item["is_final"]]
        self.assertEqual(len(finals), 1)
        self.assertEqual(finals[0]["text"], "what is f at negative two")
        self.assertEqual(finals[0]["end_ms"], 3000)  # clamped to the audio duration
        for item in items:
            decode_segment(item, 30_000)
        final_call = model.calls[-1][1]
        self.assertEqual((final_call["language"], final_call["vad_filter"], final_call["beam_size"]), ("en", True, 5))
        self.assertIn("solid curve", final_call["initial_prompt"])
        self.assertTrue(adapter.decodes[-1].final)

    async def test_empty_stream_and_blank_output(self):
        adapter = WhisperStreamingASR("small", whisper_model=FakeWhisper(""))
        self.assertEqual(await self.collect(adapter, 0), [])
        self.assertEqual(await self.collect(adapter, 5), [])

    def test_configuration_errors(self):
        with self.assertRaises(ConfigurationError):
            WhisperStreamingASR("", whisper_model=FakeWhisper())
        with self.assertRaises(ConfigurationError):
            WhisperStreamingASR.from_config(PipelineConfig(), whisper_model=FakeWhisper())
        with self.assertRaises(ConfigurationError):
            WhisperStreamingASR("small", whisper_model=object())
        self.assertLess(len(build_prompt(tuple(f"label {i}" for i in range(500)))), 1000)


class SpeechMetricTests(unittest.TestCase):
    def test_numbers_and_minus_are_normalised(self):
        self.assertEqual(normalise_words("What is f at x = -2.5?"),
                         ["what", "is", "f", "at", "x", "equals", "negative", "two", "point", "five"])
        self.assertEqual(normalise_words("minus three"), normalise_words("-3"))
        self.assertEqual(normalise_words("point five"), normalise_words(".5"))
        self.assertEqual(normalise_words("zero point seven five"), normalise_words("0.75"))
        self.assertEqual(normalise_words("What's"), ["what", "is"])

    def test_word_error_rate(self):
        self.assertEqual(word_error_rate("and at negative two point five", "And at -2.5?"), (0.0, 0, 6))
        self.assertEqual(word_error_rate("um so what is it", "so what is it")[1], 1)
        self.assertEqual(word_error_rate("a b", "a c d")[1], 2)


if __name__ == "__main__":
    unittest.main()
