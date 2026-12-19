import asyncio
import struct
import unittest
from dataclasses import replace
from threading import Event
from unittest.mock import Mock

from pipeline import Pipeline
from pipeline.config import PipelineConfig
from pipeline.contracts import AudioSpec, Focus, PdfLocation, RequestContext, record_dict
from pipeline.errors import AccessDeniedError, FeatureUnavailableError
from pipeline.graph.access import LiveGraphAccess
from pipeline.graph.schema import GraphIntegrityError
from pipeline.graph.store import SQLiteGraphStore
from pipeline.ports import LivePorts
from pipeline.reasoning.engine import ReasoningEngine
from pipeline.reasoning.intent import RuleIntentProvider
from pipeline.voice.contracts import VoicePolicy
from pipeline.voice.errors import AudioFrameError, VoiceTurnError
from test_reasoning_engine import build_unseen_graph
from test_voice_asr import segment


PCM = struct.pack("<h", 1500) * 1600
QUESTION = "How much higher is this one than the solid one?"


class StreamingSpeech:
    def __init__(self, question=QUESTION, *, gate=None, **extra):
        self.question = question
        self.gate = gate
        self.extra = extra
        self.received = []
        self.started = asyncio.Event()
        self.ended = asyncio.Event()
        self.closed = asyncio.Event()

    async def transcribe_stream(self, frames, spec, glossary, context, config):
        self.glossary = glossary
        count = 0
        try:
            async for frame in frames:
                self.received.append(frame)
                count += 1
                if count == 1:
                    yield segment(text="interim", final=False)
                    self.started.set()
            self.ended.set()
            if self.gate is not None:
                await self.gate.wait()
            if count and self.question:
                yield segment(text=self.question, **self.extra)
        finally:
            self.closed.set()


class VoiceSessionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.store = SQLiteGraphStore()
        self.addCleanup(self.store.close)
        self.context = RequestContext("owner", "session", ("lesson",), "en", "request")
        self.ref = build_unseen_graph(self.store, self.context)
        self.focus = Focus("lesson", self.ref.scope.revision, "f_block", PdfLocation(1, "f_block"), 7, "f_visual", 1)
        self.config = PipelineConfig(mode="live", provider_timeout_seconds=3)
        self.engine = ReasoningEngine(self.store, RuleIntentProvider(), self.config)
        self.speech = StreamingSpeech()
        self.ai = self.pipeline(self.speech)

    def pipeline(self, speech, engine=None):
        access = LiveGraphAccess(self.store)
        ai = Pipeline.live(self.config, self.context, LivePorts(Mock(), Mock(), speech=speech, evidence=access,
                                                               reasoning=engine or self.engine))
        self.addAsyncCleanup(ai.close_voice)
        return ai

    async def open(self, policy=None):
        return await self.ai.open_turn(self.focus, AudioSpec(), "session", policy)

    async def test_final_only_reasoning_replay_and_followup(self):
        ask = Mock(wraps=self.ai.ask_detailed)
        self.ai.ask_detailed = ask
        turn = await self.open()
        events = list(await self.ai.push_audio(turn.turn_id, 0, PCM))
        await asyncio.wait_for(self.speech.started.wait(), 1)
        events += await self.ai.poll_turn_events(turn.turn_id)
        self.assertTrue(any(item.kind == "partial_transcript" for item in events))
        ask.assert_not_called()
        await self.ai.push_audio(turn.turn_id, 0, PCM)
        first, repeated = await asyncio.gather(self.ai.finish_turn(turn.turn_id), self.ai.finish_turn(turn.turn_id))
        self.assertEqual(first, repeated)
        self.assertEqual([item.kind for item in first], ["final_transcript", "answer"])
        self.assertEqual(first[0].transcript.text, QUESTION)
        self.assertIn("20 units higher", first[1].answer.answer)
        self.assertTrue({"formula_f", "formula_g"} <= {link.evidence_id for link in first[1].answer.citations})
        self.assertEqual(len(self.speech.received), 1)
        self.assertEqual(ask.call_count, 1)
        self.assertEqual(len({item.sequence for item in (*events, *first)}), len(events) + len(first))
        self.assertTrue(all((item.selection_epoch, item.turn_id, item.session_id) == (7, turn.turn_id, "session")
                            for item in (*events, *first)))
        self.assertEqual(record_dict(first[1])["kind"], "answer")
        self.assertEqual(await self.ai.poll_turn_events(turn.turn_id), ())
        output = await self.ai.synthesise_answer(first[1].answer, "default")
        self.assertEqual(output.fallback_reason, "client_speech")
        self.assertIn("Twenty units higher", output.text)
        self.speech.question = "And at zero?"
        next_turn = await self.open()
        await self.ai.push_audio(next_turn.turn_id, 0, PCM)
        second = await self.ai.finish_turn(next_turn.turn_id)
        self.assertIn("5 units higher", second[-1].answer.answer)

    async def test_access_active_and_transport_failure(self):
        with self.assertRaises(AccessDeniedError):
            await self.ai.open_turn(self.focus, AudioSpec(), "other")
        with self.assertRaises(GraphIntegrityError):
            await self.ai.open_turn(replace(self.focus, item_id="bad", location=PdfLocation(1, "bad")), AudioSpec(), "session")
        turn = await self.open()
        with self.assertRaises(VoiceTurnError):
            await self.open()
        with self.assertRaises(VoiceTurnError):
            await self.ai.finish_turn("unknown")
        with self.assertRaises(AudioFrameError):
            await self.ai.push_audio(turn.turn_id, 1, PCM)
        result = await self.ai.finish_turn(turn.turn_id)
        self.assertEqual(result[-1].reason, "audio_transport_error")
        await self.ai.close_voice()
        with self.assertRaises(VoiceTurnError):
            await self.open()
        with self.assertRaises(FeatureUnavailableError):
            await Pipeline().open_turn(self.focus, AudioSpec(), "session")
        incomplete = Pipeline.live(self.config, self.context, LivePorts(Mock(), Mock()))
        with self.assertRaises(FeatureUnavailableError):
            await incomplete.open_turn(self.focus, AudioSpec(), "session")

    async def test_automatic_silence_and_endpoint(self):
        policy = VoicePolicy(max_audio_seconds=2, auto_endpoint=True, no_speech_timeout_ms=100,
                             trailing_silence_ms=100, provider_timeout_seconds=3)
        turn = await self.open(policy)
        await self.ai.push_audio(turn.turn_id, 0, bytes(3200))
        result = await self.ai.finish_turn(turn.turn_id)
        self.assertEqual((result[-1].kind, result[-1].reason), ("no_speech", "no_speech_timeout"))
        turn = await self.open(policy)
        await self.ai.push_audio(turn.turn_id, 0, PCM)
        events = await self.ai.push_audio(turn.turn_id, 1, bytes(3200))
        self.assertIn("endpoint", [item.kind for item in events])
        self.assertEqual((await self.ai.finish_turn(turn.turn_id))[-1].kind, "answer")

    async def test_cancel_during_asr_finalisation(self):
        speech = StreamingSpeech(gate=asyncio.Event())
        self.ai = self.pipeline(speech)
        ask = Mock(wraps=self.ai.ask_detailed)
        self.ai.ask_detailed = ask
        turn = await self.open()
        await self.ai.push_audio(turn.turn_id, 0, PCM)
        finishing = asyncio.create_task(self.ai.finish_turn(turn.turn_id))
        await asyncio.wait_for(speech.ended.wait(), 1)
        cancelled = await self.ai.cancel_turn(turn.turn_id, "escape")
        self.assertEqual(await finishing, (cancelled,))
        speech.gate.set()
        await asyncio.wait_for(speech.closed.wait(), 1)
        self.assertEqual(await self.ai.finish_turn(turn.turn_id), (cancelled,))
        self.assertEqual(await self.ai.push_audio(turn.turn_id, 1, PCM), ())
        ask.assert_not_called()

    async def test_cancel_during_reasoning_drops_late_result(self):
        entered, release, finished = Event(), Event(), Event()
        base = RuleIntentProvider()

        class BlockingIntent:
            def parse_intent(self, *args):
                entered.set()
                release.wait(3)
                try:
                    return base.parse_intent(*args)
                finally:
                    finished.set()

        self.addCleanup(release.set)
        engine = ReasoningEngine(self.store, BlockingIntent(), self.config)
        self.ai = self.pipeline(StreamingSpeech(), engine)
        turn = await self.open()
        await self.ai.push_audio(turn.turn_id, 0, PCM)
        finishing = asyncio.create_task(self.ai.finish_turn(turn.turn_id))
        self.assertTrue(await asyncio.to_thread(entered.wait, 2))
        events = await self.ai.poll_turn_events(turn.turn_id)
        self.assertEqual([item.kind for item in events], ["final_transcript"])
        cancelled = await self.ai.cancel_turn(turn.turn_id, "escape")
        self.assertEqual(await finishing, (cancelled,))
        release.set()
        self.assertTrue(await asyncio.to_thread(finished.wait, 2))
        self.assertEqual((await self.ai.finish_turn(turn.turn_id))[-1].kind, "cancelled")
        self.assertEqual(engine.ask_detailed(self.focus, QUESTION, "session", turn.turn_id, self.context).status, "cancelled")

    async def test_ambiguity_and_no_final_speech(self):
        self.ai = self.pipeline(StreamingSpeech("at four", alternatives=[{"text": "at for", "confidence": 0.9}]))
        ask = Mock(wraps=self.ai.ask_detailed)
        self.ai.ask_detailed = ask
        turn = await self.open()
        await self.ai.push_audio(turn.turn_id, 0, PCM)
        result = await self.ai.finish_turn(turn.turn_id)
        self.assertEqual(result[-1].answer.status, "clarify")
        self.assertIn("at for", result[-1].answer.clarification)
        ask.assert_not_called()
        self.ai = self.pipeline(StreamingSpeech(""))
        turn = await self.open()
        await self.ai.push_audio(turn.turn_id, 0, PCM)
        self.assertEqual((await self.ai.finish_turn(turn.turn_id))[-1].kind, "no_speech")

    async def test_finalisation_timeout(self):
        self.ai = self.pipeline(StreamingSpeech(gate=asyncio.Event()))
        turn = await self.open(VoicePolicy(provider_timeout_seconds=1))
        await self.ai.push_audio(turn.turn_id, 0, PCM)
        result = await self.ai.finish_turn(turn.turn_id)
        self.assertEqual((result[-1].kind, result[-1].reason), ("failed", "speech_finalisation_timeout"))

    async def test_wall_clock_deadline_and_reuse(self):
        turn = await self.open(VoicePolicy(max_audio_seconds=1, provider_timeout_seconds=3))
        # Do not deliver frames or a finish signal. The wall clock still releases the active turn.
        await asyncio.sleep(1.1)
        result = await self.ai.finish_turn(turn.turn_id)
        self.assertEqual((result[-1].kind, result[-1].reason), ("cancelled", "recording_timeout"))
        new_turn = await self.open()
        self.assertNotEqual(new_turn.turn_id, turn.turn_id)
        await self.ai.cancel_turn(new_turn.turn_id, "escape")

    async def test_provider_invalid_timing_never_reaches_reasoning(self):
        class InvalidSpeech:
            async def transcribe_stream(self, frames, spec, glossary, context, config):
                async for _ in frames:
                    yield segment(end=200, text="at four")

        self.ai = self.pipeline(InvalidSpeech())
        ask = Mock(wraps=self.ai.ask_detailed)
        self.ai.ask_detailed = ask
        turn = await self.open()
        await self.ai.push_audio(turn.turn_id, 0, PCM)
        result = await self.ai.finish_turn(turn.turn_id)
        self.assertEqual((result[-1].kind, result[-1].reason), ("failed", "speech_provider_failed"))
        ask.assert_not_called()
