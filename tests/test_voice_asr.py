import asyncio
import unittest

from pipeline.config import PipelineConfig
from pipeline.contracts import AudioSpec, RequestContext
from pipeline.errors import OutputValidationError, ProviderTimeoutError
from pipeline.voice.asr import TranscriptAssembler, assemble_final, decode_segment, normalise_math_speech, transcribe_stream
from pipeline.voice.contracts import TranscriptAlternative, TranscriptSegment, UncertainSpan


def segment(result_id="a", start=0, end=50, text="at four", final=True, **extra):
    return {"result_id": result_id, "start_ms": start, "end_ms": end, "text": text, "is_final": final, **extra}


class TranscriptTests(unittest.TestCase):
    def test_decode_and_invalid_segment(self):
        result = decode_segment(segment(alternatives=[{"text": "at for", "confidence": 0.01}],
                                        uncertain_spans=[{"start": 3, "end": 7, "alternatives": ["for"]}]), 100)
        self.assertEqual(result.alternatives[0].confidence, 0.01)
        self.assertEqual(result.uncertain_spans[0].alternatives, ("for",))
        for raw in (segment(end=101), segment(start=-1), segment(final=1), segment(extra="unsupported"),
                    segment(uncertain_spans=[{"start": 0, "end": 100}]), segment(alternatives=[{"text": "alt", "confidence": float("nan")}])):
            with self.subTest(raw=raw), self.assertRaises(OutputValidationError):
                decode_segment(raw, 100)

    def test_partial_replacement_order_and_duplicate_final(self):
        early_partial = TranscriptSegment("a", 0, 40, "at", False)
        early_final = TranscriptSegment("a", 0, 50, "at", True)
        late = TranscriptSegment("b", 50, 100, "four", True, uncertain_spans=(UncertainSpan(0, 4, ("for",)),))
        transcript = assemble_final((late, early_partial, early_final, early_final, early_partial))
        self.assertEqual(transcript.text, "at four")
        self.assertEqual(transcript.uncertain_spans[0].start, 3)
        self.assertEqual(assemble_final((early_partial,)).text, "")
        assembler = TranscriptAssembler()
        self.assertTrue(assembler.add(early_partial))
        self.assertTrue(assembler.add(early_final))
        self.assertFalse(assembler.add(early_final))
        with self.assertRaises(OutputValidationError):
            assembler.add(TranscriptSegment("a", 0, 50, "different", True))
        assembler.clear()
        self.assertEqual(assembler.final().text, "")

    def test_overlap_and_provider_budget(self):
        with self.assertRaises(OutputValidationError):
            assemble_final((TranscriptSegment("a", 0, 50, "one", True), TranscriptSegment("b", 20, 100, "two", True)))
        assembler = TranscriptAssembler(max_events=1)
        assembler.add(TranscriptSegment("a", 0, 50, "one", False))
        with self.assertRaises(OutputValidationError):
            assembler.add(TranscriptSegment("a", 0, 50, "one", True))
        with self.assertRaises(OutputValidationError):
            TranscriptAssembler(max_buffer_chars=3).add(TranscriptSegment("a", 0, 50, "four", True))

    def test_math_uncertainty_preserves_text_and_requests_clarification(self):
        math = assemble_final((TranscriptSegment("a", 0, 100, "at four", True, (TranscriptAlternative("at for", 0.99),)),))
        normalized = normalise_math_speech(math)
        self.assertEqual(normalized.text, "at four")
        self.assertIn("at for", normalized.clarification)
        alternative = assemble_final((TranscriptSegment("a", 0, 100, "one", True, (TranscriptAlternative("negative one"),)),))
        self.assertIsNotNone(normalise_math_speech(alternative).clarification)
        aliases = assemble_final((TranscriptSegment("a", 0, 100, "g", True, (TranscriptAlternative("f"),)),))
        self.assertIsNotNone(normalise_math_speech(aliases, ("f", "g")).clarification)
        same = assemble_final((TranscriptSegment("a", 0, 100, "at four", True, (TranscriptAlternative("at 4", 0.01),)),))
        self.assertIsNone(normalise_math_speech(same).clarification)
        text = assemble_final((TranscriptSegment("a", 0, 100, "negative one squared", True),))
        self.assertEqual(normalise_math_speech(text).text, "negative one squared")


class StreamingTests(unittest.IsolatedAsyncioTestCase):
    async def test_streaming_adapter_and_final_only_assembly(self):
        class Provider:
            async def transcribe_stream(self, frames, spec, glossary, context, config):
                count = 0
                async for frame in frames:
                    self.frames.append(frame)
                    count += 1
                    if count == 1:
                        yield segment(text="at", final=False)
                yield segment(text="at four", final=True)
            frames = []
        async def frames():
            yield b"\x00\x00" * 1600
            yield b"\x01\x00" * 1600
        provider = Provider()
        context = RequestContext("owner", "session", ("lesson",), "en", "r")
        output = [item async for item in transcribe_stream(frames(), AudioSpec(), ("f",), context, PipelineConfig(), provider, 200)]
        self.assertEqual([item.is_final for item in output], [False, True])
        self.assertEqual(assemble_final(tuple(output)).text, "at four")
        self.assertEqual(len(provider.frames), 2)

    async def test_provider_timeout_and_malformed_output(self):
        class Timeout:
            async def transcribe_stream(self, *args):
                if False:
                    yield None
                raise TimeoutError("private detail")
        class Malformed:
            async def transcribe_stream(self, *args):
                yield {"answer": "fake"}
        async def frames():
            yield b"\x00\x00"
        context = RequestContext("owner", "session", ("lesson",), "en", "r")
        for provider, error in ((Timeout(), ProviderTimeoutError), (Malformed(), OutputValidationError)):
            with self.subTest(provider=provider), self.assertRaises(error):
                _ = [item async for item in transcribe_stream(frames(), AudioSpec(), (), context, PipelineConfig(), provider, 100)]
