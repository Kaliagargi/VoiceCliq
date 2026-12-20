"""Local speech recognition with faster-whisper (CTranslate2 Whisper), implementing SpeechRecognitionPort.

Design §7 transcribe_stream. Audio never leaves the machine. Whisper is not a native streaming
model, so this adapter re-decodes the growing buffer at a bounded interval to produce partial
display hypotheses (is_final=False) and decodes the complete utterance once at end of stream
to produce final segments. Only final segments reach reasoning (enforced by the voice session).

No confidence threshold is applied: word probabilities are not calibrated (design §7
assemble_final). Uncertain-span clarification therefore relies on the reasoning layer, which
rejects or clarifies numbers that do not parse.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterable, AsyncIterator
from dataclasses import dataclass

from ..config import PipelineConfig
from ..contracts import AudioSpec, RequestContext
from ..errors import ConfigurationError, InputValidationError

logger = logging.getLogger("pipeline.adapters.whisper_asr")

MATH_VOCABULARY = ("x equals", "negative", "minus", "point", "squared", "vertex", "minimum", "maximum",
                   "curve", "solid", "dashed", "dotted", "higher", "lower")


@dataclass(frozen=True, slots=True)
class DecodeRecord:
    """Operational metadata for one Whisper decode. No audio or text."""

    final: bool
    audio_ms: int
    decode_ms: int
    segments: int


def build_prompt(glossary: tuple[str, ...]) -> str:
    """Bias decoding toward lesson labels and spoken mathematics (bounded, local only)."""
    words = list(dict.fromkeys((*glossary[:32], *MATH_VOCABULARY)))
    return "Questions about a maths worksheet: " + ", ".join(words) + "."


class WhisperStreamingASR:
    """faster-whisper adapter. Model loading is explicit and happens once per instance."""

    def __init__(self, model: str, *, device: str = "cpu", compute_type: str = "int8",
                 partial_interval_ms: int = 2000, beam_size: int = 5, whisper_model: object | None = None,
                 download_root: str | None = None) -> None:
        if not isinstance(model, str) or not model.strip():
            raise ConfigurationError("Set DRISHTIAI_SPEECH_MODEL to a faster-whisper size (e.g. small) or local path.")
        if type(partial_interval_ms) is not int or partial_interval_ms < 500:
            raise ConfigurationError("partial_interval_ms must be an integer of at least 500.")
        self.model_name = model.strip()
        self.partial_interval_ms = partial_interval_ms
        self.beam_size = beam_size
        self.decodes: list[DecodeRecord] = []
        if whisper_model is None:
            try:
                from faster_whisper import WhisperModel
            except ImportError as exc:
                raise ConfigurationError("Install faster-whisper to use the local ASR adapter.") from exc
            whisper_model = WhisperModel(self.model_name, device=device, compute_type=compute_type,
                                         download_root=download_root)
        if not callable(getattr(whisper_model, "transcribe", None)):
            raise ConfigurationError("Whisper model must expose transcribe().")
        self._model = whisper_model

    @classmethod
    def from_config(cls, config: PipelineConfig, **kwargs) -> "WhisperStreamingASR":
        """DRISHTIAI_ASR_BEAM optionally sets the final-pass beam width (default 5)."""
        if "beam_size" not in kwargs:
            import os
            from .credentials import read_env_file
            beam = {**read_env_file(), **os.environ}.get("DRISHTIAI_ASR_BEAM")
            if beam:
                if not beam.isdigit() or not 1 <= int(beam) <= 10:
                    raise ConfigurationError("DRISHTIAI_ASR_BEAM must be an integer from 1 to 10.")
                kwargs["beam_size"] = int(beam)
        return cls(config.speech_model or "", **kwargs)

    def _decode(self, pcm: bytes, prompt: str, final: bool) -> list[tuple[int, int, str]]:
        """Blocking decode of 16 kHz mono s16le PCM into (start_ms, end_ms, text) segments."""
        import numpy as np

        started = time.monotonic()
        audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        segments, _ = self._model.transcribe(audio, language="en", beam_size=self.beam_size if final else 1,
                                             initial_prompt=prompt, vad_filter=True,
                                             condition_on_previous_text=False, without_timestamps=False)
        duration_ms = len(pcm) // 32
        result = []
        for item in segments:
            text = item.text.strip()
            if not text:
                continue
            start = max(0, min(duration_ms, int(item.start * 1000)))
            end = max(start, min(duration_ms, int(item.end * 1000)))
            result.append((start, end, text))
        self.decodes.append(DecodeRecord(final, duration_ms, int((time.monotonic() - started) * 1000), len(result)))
        return result

    async def transcribe_stream(self, frames: AsyncIterable[bytes], spec: AudioSpec, glossary: tuple[str, ...],
                                context: RequestContext, config: PipelineConfig) -> AsyncIterator[dict]:
        """Yield partial hypotheses during the stream and final segments after it ends."""
        if not isinstance(spec, AudioSpec):
            raise InputValidationError("Whisper adapter requires the agreed AudioSpec.")
        prompt = build_prompt(glossary)
        buffer = bytearray()
        decoded_bytes = 0
        interval_bytes = spec.sample_rate_hz * 2 * self.partial_interval_ms // 1000
        pending: asyncio.Task | None = None
        try:
            async for frame in frames:
                buffer.extend(frame)
                if pending is not None and pending.done():
                    partial = pending.result()
                    pending = None
                    if partial:
                        yield {"result_id": "partial", "start_ms": partial[0][0], "end_ms": partial[-1][1],
                               "text": " ".join(text for _, _, text in partial), "is_final": False}
                if pending is None and len(buffer) - decoded_bytes >= interval_bytes:
                    decoded_bytes = len(buffer)
                    pending = asyncio.create_task(asyncio.to_thread(self._decode, bytes(buffer), prompt, False))
            if pending is not None:
                # Cancelling a to_thread task does not stop its running model decode.
                # Finish it before the final pass so both calls cannot race on the model.
                try:
                    await pending
                except Exception:
                    logger.warning("Late partial Whisper decode failed; continuing with final decode.")
                pending = None
            if not buffer:
                return
            final = await asyncio.to_thread(self._decode, bytes(buffer), prompt, True)
            for index, (start, end, text) in enumerate(final):
                yield {"result_id": f"final-{index}", "start_ms": start, "end_ms": end, "text": text, "is_final": True}
        finally:
            if pending is not None:
                pending.cancel()
            buffer.clear()
