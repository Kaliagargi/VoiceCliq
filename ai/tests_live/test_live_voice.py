"""REAL-INFERENCE Phase 4 test: recorded human speech through the public voice API.

Path: m4a recording -> 16 kHz mono PCM frames -> Pipeline.open_turn/push_audio/finish_turn
      -> faster-whisper (local) -> final transcript -> Gemini intent -> symbolic reasoning -> Answer.

Skipped unless DRISHTIAI_LIVE=1. Needs GEMINI_API_KEY, DRISHTIAI_INTENT_MODEL, DRISHTIAI_SPEECH_MODEL
and the recordings listed in test_audio/transcripts.txt (audio files are git-ignored).
Whisper weights download on first use; mount a volume on /root/.cache/huggingface to keep them.

Unseen graph: f(x) = 3(x+1)^2+4 dashed, g(x) = -2(x+1)^2+4 solid. Focus f, cursor x = 1.
Hand-computed: f(1)=16 g(1)=-4 | f(-2.5)=10.75 g(-2.5)=-0.5 | f(-3)=16 | min f = 4 at x=-1 |
f(0.75)=13.1875 g(0.75)=-2.125 | f(4)=79 g(4)=-46 | f(2)=31 | f(0.5)=10.75 | f(-1)=4.
Output: docs/evidence/phase4_live_voice.json
"""

import asyncio
import json
import os
import sys
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))

from pipeline import Pipeline  # noqa: E402
from pipeline.adapters.credentials import read_env_file  # noqa: E402
from pipeline.adapters.gemini_intent import GeminiIntentProvider  # noqa: E402
from pipeline.adapters.whisper_asr import WhisperStreamingASR  # noqa: E402
from pipeline.config import PipelineConfig  # noqa: E402
from pipeline.contracts import AudioSpec, Focus, PdfLocation, RequestContext  # noqa: E402
from pipeline.evaluation.metrics import word_error_rate  # noqa: E402
from pipeline.graph.access import LiveGraphAccess  # noqa: E402
from pipeline.graph.store import SQLiteGraphStore  # noqa: E402
from pipeline.ports import LivePorts  # noqa: E402
from pipeline.reasoning.engine import ReasoningEngine  # noqa: E402
from pipeline.reasoning.intent import extract_x  # noqa: E402
from test_reasoning_engine import build_unseen_graph  # noqa: E402

_ENV = {**read_env_file(), **os.environ}
LIVE = _ENV.get("DRISHTIAI_LIVE") == "1"
REALTIME = _ENV.get("DRISHTIAI_REALTIME") == "1"  # push 100 ms frames at real-time pace so partials can appear
AUDIO = ROOT / "test_audio"

# stem -> (session, expectation, required substrings). Clip 02 follows clip 01 in the same session.
EXPECT = {
    "01_compare": ("a", "answered", ("20", "higher")),
    "02_followup": ("a", "answered", ("11.25", "higher")),
    "03_minus": ("b", "answered", ("16",)),
    "04_minimum": ("c", "answered", ("4", "-1")),
    "05_reversed": ("d", "answered", ("15.3125", "lower")),
    "06_other": ("e", "answered", ("125", "higher")),
    "07_for_four": ("f", "answered", ("31",)),
    "08_point": ("g", "answered", ("10.75",)),
    "09_noise": ("h", "answered", ("20", "higher")),
    "10_pause": ("i", "answered", ("4 units",)),
    "11_casual": ("j", "answered", ("4", "-1")),
    "12_offtopic": ("k", "not_answered", ()),
    "13_cancel": ("l", "cancelled", ()),
    "14_silence": ("m", "not_answered", ()),
}


class UnusedSource:
    """Source analysis is not part of this test; any call is a test error."""

    def analyze_pdf(self, *args):
        raise AssertionError("PDF analysis must not run during a voice turn.")

    def analyze_video(self, *args):
        raise AssertionError("Video analysis must not run during a voice turn.")


def references() -> dict[str, str]:
    result = {}
    for line in (AUDIO / "transcripts.txt").read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#") and "|" in line:
            stem, text = line.split("|", 1)
            result[stem.strip()] = text.strip()
    return result


def load_pcm(stem: str) -> bytes:
    from faster_whisper import decode_audio
    import numpy as np

    path = next(p for ext in (".wav", ".m4a", ".mp3") if (p := AUDIO / (stem + ext)).exists())
    samples = decode_audio(str(path), sampling_rate=16_000)
    return (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2").tobytes()


def x_signature(text: str):
    parameter = extract_x(text)
    return (tuple(str(v) for v in parameter.values), parameter.explicit, parameter.ambiguous)


@unittest.skipUnless(LIVE, "Set DRISHTIAI_LIVE=1 to run real-model voice tests.")
class LiveVoiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_recorded_speech_end_to_end(self):
        config = PipelineConfig(mode="live", intent_model=_ENV.get("DRISHTIAI_INTENT_MODEL") or None,
                                speech_model=_ENV.get("DRISHTIAI_SPEECH_MODEL") or None)
        load_started = time.monotonic()
        asr = WhisperStreamingASR.from_config(config)
        model_load_ms = int((time.monotonic() - load_started) * 1000)
        intent = GeminiIntentProvider.from_config(config, max_calls=40)
        store = SQLiteGraphStore()
        self.addCleanup(store.close)
        build_ctx = RequestContext("owner", "build", ("lesson",), "en", "build")
        ref = build_unseen_graph(store, build_ctx, first_a=3, second_a=-2, first_style="dashed", second_style="solid")
        engine = ReasoningEngine(store, intent, config)
        focus = Focus("lesson", ref.scope.revision, "f_block", PdfLocation(1, "f_block"), 0, "f_visual", 1)
        spec = AudioSpec()
        texts = references()
        pipelines: dict[str, Pipeline] = {}
        records, failures = [], []
        for stem, (session, expected, needles) in EXPECT.items():
            if session not in pipelines:
                ctx = RequestContext("owner", session, ("lesson",), "en", f"req-{session}")
                pipelines[session] = Pipeline.live(config, ctx, LivePorts(UnusedSource(), UnusedSource(), speech=asr,
                                                                          evidence=LiveGraphAccess(store), reasoning=engine))
            ai = pipelines[session]
            pcm = load_pcm(stem)
            frames = [pcm[i:i + spec.frame_bytes] for i in range(0, len(pcm), spec.frame_bytes)]
            decodes_before = len(asr.decodes)
            calls_before = len(intent.calls)
            turn = await ai.open_turn(focus, spec, session)
            events = []
            if expected == "cancelled":
                for seq, frame in enumerate(frames[:len(frames) // 2]):
                    events += await ai.push_audio(turn.turn_id, seq, frame)
                started = time.monotonic()
                events.append(await ai.cancel_turn(turn.turn_id, "escape"))
                await asyncio.sleep(0.5)
                events += await ai.poll_turn_events(turn.turn_id)
            else:
                capture_started = time.monotonic()
                first_partial_ms = None
                for seq, frame in enumerate(frames):
                    events += await ai.push_audio(turn.turn_id, seq, frame)
                    if REALTIME:
                        await asyncio.sleep(spec.frame_ms / 1000)
                        events += await ai.poll_turn_events(turn.turn_id)
                    else:
                        await asyncio.sleep(0)
                    if first_partial_ms is None and any(e.kind == "partial_transcript" for e in events):
                        first_partial_ms = int((time.monotonic() - capture_started) * 1000)
                started = time.monotonic()
                events += await ai.finish_turn(turn.turn_id)
            finish_ms = int((time.monotonic() - started) * 1000)
            kinds = [e.kind for e in events]
            final = next((e.transcript.text for e in events if e.kind == "final_transcript"), "")
            answer = next((e.answer for e in events if e.kind == "answer"), None)
            status = answer.status if answer else kinds[-1] if kinds else "none"
            if expected == "answered":
                ok = answer is not None and answer.status == "answered" and all(n in (answer.answer or "") for n in needles)
            elif expected == "cancelled":
                ok = "cancelled" in kinds and "answer" not in kinds
            else:
                ok = answer is None or answer.status != "answered"
            reference = texts.get(stem, "")
            wer, edits, ref_words = word_error_rate(reference, final) if reference else (None, None, 0)
            records.append({
                "clip": stem, "reference": reference, "final_transcript": final,
                "partials": sum(1 for k in kinds if k == "partial_transcript"), "event_kinds": kinds,
                "wer": wer, "edits": edits, "reference_words": ref_words,
                "x_match": (x_signature(reference) == x_signature(final)) if reference and final else None,
                "expected": expected, "required": list(needles), "status": status,
                "answer": answer.answer if answer else None, "clarification": answer.clarification if answer else None,
                "pass": ok, "finish_to_result_ms": finish_ms,
                "model_candidates": list(intent.last_candidates) if len(intent.calls) > calls_before else None,
                "requoted_phrases": list(intent.last_rejections) if len(intent.calls) > calls_before else None,
                "asr_final_decode_ms": next((d.decode_ms for d in asr.decodes[decodes_before:] if d.final), None),
                "intent_ms": intent.calls[-1].latency_ms if len(intent.calls) > calls_before else None,
                "audio_ms": len(pcm) // 32,
                "realtime_pacing": REALTIME,
                "first_partial_after_ms": None if expected == "cancelled" else first_partial_ms,
                "partial_texts": [e.segment.text for e in events if e.kind == "partial_transcript"][:6],
            })
            if not ok:
                failures.append(stem)
        for ai in pipelines.values():
            await ai.close_voice()
        scored = [r for r in records if r["reference_words"] and r["clip"] != "13_cancel"]
        total_edits = sum(r["edits"] for r in scored)
        total_words = sum(r["reference_words"] for r in scored)
        out = Path(_ENV.get("DRISHTIAI_EVIDENCE_OUT") or ROOT / "docs" / "evidence" / "phase4_live_voice.json")
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps({
            "asr_model": f"faster-whisper {asr.model_name} (cpu, int8, final beam {asr.beam_size})", "intent_model": intent.model,
            "intent_thinking": intent.thinking_level or "model default", "realtime_pacing": REALTIME,
            "asr_model_load_ms": model_load_ms, "corpus_wer": total_edits / total_words if total_words else None,
            "corpus_wer_basis": f"{total_edits} edits / {total_words} reference words over {len(scored)} clips",
            "x_value_match": f"{sum(1 for r in scored if r['x_match'])}/{len(scored)}",
            "passed": len(EXPECT) - len(failures), "total": len(EXPECT), "clips": records,
        }, indent=2), encoding="utf-8")
        self.assertEqual(failures, [], f"Live voice failures recorded in {out}")


if __name__ == "__main__":
    unittest.main()
