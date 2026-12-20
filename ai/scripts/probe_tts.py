"""Try Gemini text-to-speech on real DrishtiAI outputs and save WAV files to listen to.

  python scripts/probe_tts.py [voice]          (billable: four short TTS calls, well under one cent)

Needs GEMINI_API_KEY and DRISHTIAI_TTS_MODEL. If DRISHTIAI_TTS_MODEL is unset, lists the TTS models this key can
use and stops. Audio goes to review_data/tts_samples/ (git-ignored); timings to docs/evidence/probe_tts.json.
"""
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from pipeline.adapters.credentials import read_env_file, require_secret  # noqa: E402
from pipeline.adapters.gemini_tts import DEFAULT_VOICE, GeminiSpeechSynthesis  # noqa: E402
from pipeline.voice.speech import speakable  # noqa: E402

SAMPLES = {  # one of each kind of text DrishtiAI reads aloud, taken from earlier live runs
    "answer": "At x equals 2.5, this one is 20 units higher than the solid curve.",
    "pause_narration": ("Animations insert 3 as left child of 4, 8 as left child of 11, 13 as right child of 11, "
                        "14 as right child of 13, and 1 as left child of 3."),
    "practice_question": "What is the value of solid curve p(x) at x = -4? Give the numerical value in units.",
    "feedback": "Try reviewing the source and calculation. solid curve p(x) has a calculated value of -2 units at x = -4.",
}


def main() -> int:
    env = {**read_env_file(), **os.environ}
    model = env.get("DRISHTIAI_TTS_MODEL", "").strip()
    if not model:
        from google import genai
        client = genai.Client(api_key=require_secret("GEMINI_API_KEY"))
        names = [m.name.removeprefix("models/") for m in client.models.list() if "tts" in m.name.lower()]
        print("Set DRISHTIAI_TTS_MODEL in .env to one of:", *names or ["(no TTS model available to this key)"], sep="\n  ")
        return 2
    voice = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_VOICE
    out_dir = ROOT / "review_data" / "tts_samples"
    out_dir.mkdir(parents=True, exist_ok=True)
    tts = GeminiSpeechSynthesis(model, cache_dir=out_dir / "cache", max_calls=8)
    results = []
    for name, text in SAMPLES.items():
        spoken = speakable(text)
        try:
            data = tts.wav(spoken, voice)
        except Exception as exc:
            print(f"{name}: FAILED {type(exc).__name__}: {exc} | {tts.errors[-1:] or ''}")
            results.append({"sample": name, "error": f"{type(exc).__name__}: {exc}"})
            continue
        path = out_dir / f"{name}_{voice}.wav"
        path.write_bytes(data)
        call = tts.calls[-1]
        print(f"{name}: {call.audio_ms / 1000:.1f} s of audio in {call.latency_ms / 1000:.1f} s"
              f"{' (cached)' if call.cached else ''} -> {path.relative_to(ROOT)}\n    spoken: {spoken}")
        results.append({"sample": name, "spoken": spoken, "audio_ms": call.audio_ms, "latency_ms": call.latency_ms,
                        "cached": call.cached, "bytes": len(data)})
    evidence = ROOT / "docs" / "evidence" / "probe_tts.json"
    evidence.write_text(json.dumps({"model": model, "voice": voice, "samples": results}, indent=2), encoding="utf-8")
    print(f"Evidence: {evidence.relative_to(ROOT)}")
    return 0 if all("error" not in r for r in results) else 1


if __name__ == "__main__":
    sys.exit(main())
