"""Probe: can Gemini find the natural pauses in a YouTube clip, and what would it narrate in each?

  python scripts/probe_pause.py <youtube-url> <clip-start MM:SS> <clip-end MM:SS> [<true-pause-start MM:SS> <true-pause-end MM:SS>]

Billable: one Gemini video call (a 2-minute clip is about 12k input tokens, roughly $0.01-0.02).
The true pause, if given, is used only to score the answer afterwards; it is never sent to the model.
Writes docs/evidence/probe_pause_<video id>.json (or DRISHTIAI_EVIDENCE_OUT).
"""
import json
import os
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from pipeline.adapters.credentials import read_env_file, require_secret  # noqa: E402
from pipeline.adapters.gemini_video import timestamp_ms  # noqa: E402
from pipeline.adapters.youtube_metadata import YouTubeDataMetadata  # noqa: E402

INSTRUCTION = """You are timing the soundtrack of an educational video clip so that short spoken descriptions
of the visuals can be played in natural pauses without talking over anyone.

Listen to the audio carefully. Report:
- speech: every stretch where a person is speaking, as start and end times.
- gaps: every stretch of at least 1.5 seconds with no speech (silence, music or sound effects only).
  For each gap give: start, end, what fills it ("silence", "music", "sound effects" or a mix),
  what is on screen during it, and a description a narrator could read aloud in that gap for a learner
  who cannot see the screen. The description must state only what is visible, must not repeat what the
  speaker already said, and must be short enough to read in the gap at about 160 words per minute
  with half a second spare at each end. If nothing on screen needs describing, use an empty string.
All times are "MM:SS.s" measured from the start of the FULL video, not the clip. Be as precise as you can;
say in timing_confidence how sure you are ("high", "medium" or "low")."""

SCHEMA = {"type": "object", "properties": {
    "speech": {"type": "array", "items": {"type": "object", "properties": {
        "start": {"type": "string"}, "end": {"type": "string"}, "summary": {"type": "string"}},
        "required": ["start", "end", "summary"]}},
    "gaps": {"type": "array", "items": {"type": "object", "properties": {
        "start": {"type": "string"}, "end": {"type": "string"}, "audio": {"type": "string"},
        "on_screen": {"type": "string"}, "description": {"type": "string"}},
        "required": ["start", "end", "audio", "on_screen", "description"]}},
    "timing_confidence": {"type": "string"}},
    "required": ["speech", "gaps", "timing_confidence"]}


def ms(text: str) -> int:
    match = re.fullmatch(r"(\d+):(\d{1,2}(?:\.\d+)?)", text.strip())
    if match:
        return round((int(match.group(1)) * 60 + float(match.group(2))) * 1000)
    return timestamp_ms(text)


def mmss(value: int) -> str:
    return f"{value // 60000:02d}:{value % 60000 / 1000:04.1f}"


def main() -> int:
    if len(sys.argv) not in (4, 6):
        print(__doc__)
        return 2
    url, clip_start, clip_end = sys.argv[1], ms(sys.argv[2]), ms(sys.argv[3])
    truth = (ms(sys.argv[4]), ms(sys.argv[5])) if len(sys.argv) == 6 else None
    video_id = re.search(r"(?:v=|youtu\.be/)([A-Za-z0-9_-]{11})", url).group(1)
    env = {**read_env_file(), **os.environ}
    model = env.get("DRISHTIAI_VIDEO_MODEL") or env.get("DRISHTIAI_INTENT_MODEL") or ""
    meta = YouTubeDataMetadata().resolve(video_id)
    print(f"video {video_id}: duration {mmss(meta.duration_ms)}, public={meta.public}, permitted={meta.permitted}")
    if not (meta.available and meta.public and meta.permitted):
        print("Video is not public and embeddable; not analysed.")
        return 1

    from google import genai
    from google.genai import types
    client = genai.Client(api_key=require_secret("GEMINI_API_KEY"), http_options={"timeout": 300_000})
    part = types.Part(file_data=types.FileData(file_uri=f"https://www.youtube.com/watch?v={video_id}", mime_type="video/*"),
                      video_metadata=types.VideoMetadata(start_offset=f"{clip_start / 1000:g}s",
                                                         end_offset=f"{clip_end / 1000:g}s", fps=1.0))
    prompt = f"This clip runs from {mmss(clip_start)} to {mmss(clip_end)} of the full video."
    started = time.monotonic()
    response = client.models.generate_content(model=model, contents=[part, prompt], config={
        "system_instruction": INSTRUCTION, "response_mime_type": "application/json",
        "response_json_schema": SCHEMA, "temperature": 0, "max_output_tokens": 16384})
    elapsed = int((time.monotonic() - started) * 1000)
    result = json.loads(response.text)
    usage = getattr(response, "usage_metadata", None)

    print(f"\nGemini ({model}), {elapsed} ms, timing confidence: {result.get('timing_confidence')}")
    print("\nSpeech:")
    for seg in result["speech"]:
        print(f"  {seg['start']:>8} - {seg['end']:<8} {seg['summary'][:90]}")
    print("\nGaps:")
    scored = []
    for gap in result["gaps"]:
        start, end = ms(gap["start"]), ms(gap["end"])
        print(f"  {gap['start']:>8} - {gap['end']:<8} ({(end - start) / 1000:.1f} s, {gap['audio']})")
        print(f"      on screen:   {gap['on_screen']}")
        print(f"      would say:   {gap['description'] or '(nothing)'}")
        if truth:
            overlap = max(0, min(end, truth[1]) - max(start, truth[0]))
            union = max(end, truth[1]) - min(start, truth[0])
            scored.append({"start_error_s": (start - truth[0]) / 1000, "end_error_s": (end - truth[1]) / 1000,
                           "overlap_s": overlap / 1000, "iou": round(overlap / union, 3) if union else 0.0})
    verdict = None
    if truth:
        best = max(scored, key=lambda s: s["iou"], default=None)
        print(f"\nTrue pause (owner): {mmss(truth[0])} - {mmss(truth[1])} ({(truth[1] - truth[0]) / 1000:.1f} s)")
        if best and best["overlap_s"] > 0:
            print(f"Best match: start off by {best['start_error_s']:+.1f} s, end off by {best['end_error_s']:+.1f} s, "
                  f"overlap {best['overlap_s']:.1f} s, IoU {best['iou']}")
            verdict = best
        else:
            print("Gemini did not report a gap overlapping the true pause.")
        talks_over = [g for g in result["gaps"] if ms(g["start"]) < truth[0] - 1000 and ms(g["end"]) > truth[0]
                      or ms(g["start"]) < truth[1] and ms(g["end"]) > truth[1] + 1000]
        if talks_over:
            print(f"Warning: {len(talks_over)} reported gap(s) extend more than 1 s into speech around the true pause.")
    out = Path(env.get("DRISHTIAI_EVIDENCE_OUT") or ROOT / "docs" / "evidence" / f"probe_pause_{video_id}.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"video_id": video_id, "model": model, "clip": [mmss(clip_start), mmss(clip_end)],
                               "truth": [mmss(t) for t in truth] if truth else None, "elapsed_ms": elapsed,
                               "input_tokens": getattr(usage, "prompt_token_count", None),
                               "output_tokens": getattr(usage, "candidates_token_count", None),
                               "result": result, "best_match": verdict}, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nEvidence: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
