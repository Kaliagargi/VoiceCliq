"""Speech-ready answer rendering and optional bounded provider audio generation."""

import asyncio
import inspect
import re
from dataclasses import dataclass

from ..config import PipelineConfig
from ..contracts import Answer, RequestContext, require_integer, require_text
from ..errors import InputValidationError
from ..ports import SpeechSynthesisPort
from ..reasoning.plans import _spoken_source
from .contracts import SpeechOutput


@dataclass(frozen=True, slots=True)
class SpeechPreferences:
    """The learner explicitly chooses whether to hear the supporting derivation."""

    include_derivation: bool = False

    def __post_init__(self) -> None:
        if type(self.include_derivation) is not bool:
            raise InputValidationError("include_derivation must be boolean.")


def render_spoken(answer: Answer, preferences: SpeechPreferences = SpeechPreferences()) -> str | None:
    """Preserve the grounded spoken answer; append its verified calculation only on request."""
    if not isinstance(answer, Answer) or not isinstance(preferences, SpeechPreferences):
        raise InputValidationError("Speech rendering requires an Answer and typed preferences.")
    if answer.status == "cancelled":
        return None
    spoken = answer.spoken_text or answer.clarification
    if spoken is None and answer.answer is not None:
        spoken = _spoken_source(answer.answer)
    if spoken is None:
        return None
    if preferences.include_derivation and answer.status == "answered" and answer.derivation:
        spoken += " Calculation. " + ". ".join(_spoken_source(step) for step in answer.derivation)
    return spoken


def speakable(text: str) -> str:
    """Spell out maths in prose for a voice, keeping ordinary punctuation: "p(x) = -5" -> "p of x equals negative 5"."""
    text = re.sub(r"\b([A-Za-z])\(([A-Za-z])\)", r"\1 of \2", text)
    text = text.replace("²", " squared").replace("^2", " squared").replace("×", " times ").replace("÷", " divided by ")
    text = re.sub(r"(?<=[\w)])(?:−|-)(?=\d)|(?<=[\w)])\s+(?:−|-)\s+(?=\d)", " minus ", text)  # "x-4", "x - 4"
    text = re.sub(r"(?<![\w)])(?:−|-)(?=\d)", "negative ", text)  # "-2", "at -2"
    text = re.sub(r"\s*=\s*", " equals ", text)
    text = re.sub(r"\s*\(([^()]*)\)", r", \1,", text)  # asides read as a pause, not "open parenthesis"
    text = re.sub(r",\s*([,.?!])", r"\1", text)
    return " ".join(text.split()).strip(" ,")


async def synthesise(text: str, voice: str, context: RequestContext, config: PipelineConfig,
                     provider: SpeechSynthesisPort | None = None, *, max_audio_bytes: int = 4 * 1024 * 1024) -> SpeechOutput:
    """Generate optional audio with deadline and buffer limits, retaining text on recoverable failures."""
    require_text(text, "speech text")
    require_text(voice, "voice")
    require_integer(max_audio_bytes, "speech audio byte limit", 1)
    if not isinstance(context, RequestContext) or not isinstance(config, PipelineConfig) or len(text) > 4000:
        raise InputValidationError("Speech synthesis requires an authorised context and bounded text.")
    if provider is None:
        return SpeechOutput(text, fallback_reason="client_speech")
    if not callable(getattr(provider, "synthesise", None)):
        raise InputValidationError("Invalid speech synthesis adapter.")
    stream = None
    collected = bytearray()
    reason = None
    try:
        async with asyncio.timeout(config.provider_timeout_seconds):
            stream = provider.synthesise(text, voice, context, config)
            if not hasattr(stream, "__aiter__"):
                if inspect.iscoroutine(stream):
                    stream.close()
                return SpeechOutput(text, fallback_reason="invalid_audio_stream")
            async for chunk in stream:
                if type(chunk) is not bytes:
                    reason = "invalid_audio_chunk"
                    break
                if len(collected) + len(chunk) > max_audio_bytes:
                    reason = "audio_budget_exceeded"
                    break
                collected.extend(chunk)
            if not collected and reason is None:
                reason = "empty_audio"
    except asyncio.CancelledError:
        raise
    except TimeoutError:
        reason = "provider_timeout"
    except Exception:
        reason = "provider_error"
    finally:
        close = getattr(stream, "aclose", None)
        if callable(close):
            try:
                async with asyncio.timeout(config.provider_timeout_seconds):
                    await close()
            except asyncio.CancelledError:
                raise
            except Exception:
                reason = reason or "provider_cleanup_error"
    return SpeechOutput(text, fallback_reason=reason) if reason else SpeechOutput(text, audio=bytes(collected))
