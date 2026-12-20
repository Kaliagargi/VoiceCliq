"""Speech to text for spoken questions, so asking by voice works in any browser.

The browser records the question and sends it as 16 kHz mono 16-bit WAV. Transcription uses the pipeline's local
faster-whisper model when it is installed (audio stays on this machine), otherwise Gemini.
DRISHTIAI_ASR=whisper or gemini forces one; DRISHTIAI_SPEECH_MODEL picks the Whisper size (default small).
"""

from __future__ import annotations

import io
import os
import threading
import wave

from pipeline.adapters.whisper_asr import build_prompt
from pipeline.errors import ConfigurationError, InputValidationError

MAX_SECONDS = 60
RATE = 16_000
_lock = threading.Lock()
_whisper = None


def read_wav(data: bytes) -> bytes:
    """16 kHz mono 16-bit PCM from a WAV upload, bounded to MAX_SECONDS."""
    try:
        with wave.open(io.BytesIO(data)) as clip:
            if (clip.getframerate(), clip.getnchannels(), clip.getsampwidth()) != (RATE, 1, 2):
                raise InputValidationError("Send 16 kHz mono 16-bit WAV audio.")
            if clip.getnframes() > RATE * MAX_SECONDS:
                raise InputValidationError(f"Questions can be at most {MAX_SECONDS} seconds long.")
            return clip.readframes(clip.getnframes())
    except (wave.Error, EOFError) as exc:
        raise InputValidationError("The recording is not a readable WAV file.") from exc


def _whisper_model():
    global _whisper
    with _lock:
        if _whisper is None:
            from pipeline.adapters.whisper_asr import WhisperStreamingASR
            _whisper = WhisperStreamingASR(os.getenv("DRISHTIAI_SPEECH_MODEL") or "small")
        return _whisper


def whisper_text(pcm: bytes, glossary: tuple[str, ...] = ()) -> str:
    model = _whisper_model()
    with _lock:  # one decode at a time keeps CPU use bounded
        return " ".join(text for _, _, text in model._decode(pcm, build_prompt(glossary), True)).strip()


def gemini_text(wav: bytes, glossary: tuple[str, ...] = ()) -> str:
    from google import genai
    from google.genai import types
    from pipeline.adapters.credentials import require_secret
    model = (os.getenv("DRISHTIAI_INTENT_MODEL") or "").strip()
    if not model:
        raise ConfigurationError("Set DRISHTIAI_INTENT_MODEL to transcribe questions with Gemini.")
    client = genai.Client(api_key=require_secret("GEMINI_API_KEY"), http_options={"timeout": 30_000})
    hint = ("Words that may occur: " + ", ".join(glossary[:32]) + ". ") if glossary else ""
    response = client.models.generate_content(model=model, contents=[
        types.Part.from_bytes(data=wav, mime_type="audio/wav"),
        "Transcribe the student's spoken question exactly, in English, as plain text. " + hint +
        "Return only the words spoken, or an empty string if nobody speaks."], config={"temperature": 0})
    return (response.text or "").strip().strip('"')


def transcribe(wav: bytes, glossary: tuple[str, ...] = ()) -> tuple[str, str]:
    """(text, engine). Whisper first unless DRISHTIAI_ASR says otherwise; Gemini if Whisper is unavailable."""
    pcm = read_wav(wav)
    choice = (os.getenv("DRISHTIAI_ASR") or "auto").strip().lower()
    if choice in ("auto", "whisper"):
        try:
            return whisper_text(pcm, glossary), "whisper"
        except Exception:  # not installed, model download failed, ...: fall back unless Whisper was required
            if choice == "whisper":
                raise
    return gemini_text(wav, glossary), "gemini"
