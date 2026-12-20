"""Validated voice transport and event contracts shared with the application engineer."""

from dataclasses import dataclass
from typing import Literal

from ..contracts import Answer, AudioSpec, Focus, RequestContext, require_integer, require_number, require_text, require_text_tuple
from ..errors import InputValidationError


@dataclass(frozen=True, slots=True)
class VoicePolicy:
    """Bounded capture and optional heuristic endpoint detection; manual stop is default."""

    max_audio_seconds: int = 30
    auto_endpoint: bool = False
    no_speech_timeout_ms: int = 6000
    trailing_silence_ms: int = 1500
    rms_threshold: int = 400
    provider_timeout_seconds: int = 60

    def __post_init__(self) -> None:
        if type(self.auto_endpoint) is not bool:
            raise InputValidationError("auto_endpoint must be boolean.")
        for name in ("max_audio_seconds", "no_speech_timeout_ms", "trailing_silence_ms", "rms_threshold", "provider_timeout_seconds"):
            require_integer(getattr(self, name), name, 1)
        if self.max_audio_seconds > 30 or self.rms_threshold > 32767:
            raise InputValidationError("Voice capture exceeds the initial duration or PCM threshold bounds.")


@dataclass(frozen=True, slots=True)
class TurnHandle:
    """Application-visible turn token, pinned selection epoch, deadline and audio format."""

    session_id: str
    turn_id: str
    selection_epoch: int
    deadline_at: float
    audio_spec: AudioSpec

    def __post_init__(self) -> None:
        require_text(self.session_id, "session_id")
        require_text(self.turn_id, "turn_id")
        require_integer(self.selection_epoch, "selection_epoch")
        require_number(self.deadline_at, "deadline_at")
        if self.deadline_at <= 0 or not isinstance(self.audio_spec, AudioSpec):
            raise InputValidationError("Turn requires a positive deadline and agreed audio format.")


@dataclass(frozen=True, slots=True)
class VoiceSession:
    """Authorised frozen focus and transport policy for a single recording turn."""

    handle: TurnHandle
    context: RequestContext
    focus: Focus
    policy: VoicePolicy

    def __post_init__(self) -> None:
        if not isinstance(self.handle, TurnHandle) or not isinstance(self.context, RequestContext) or not isinstance(self.focus, Focus) or not isinstance(self.policy, VoicePolicy):
            raise InputValidationError("Voice session requires typed identity, focus, handle and policy.")
        self.context.require_lesson(self.focus.lesson_id, self.context.owner_scope)
        if self.handle.session_id != self.context.session_id or self.handle.selection_epoch != self.focus.selection_epoch:
            raise InputValidationError("Voice session does not match its frozen selection or caller session.")


@dataclass(frozen=True, slots=True)
class TranscriptAlternative:
    """An ASR alternative with optional uncalibrated provider confidence."""

    text: str
    confidence: float | None = None

    def __post_init__(self) -> None:
        require_text(self.text, "transcript alternative")
        if len(self.text) > 2000:
            raise InputValidationError("Transcript alternative exceeds the supported question length.")
        if self.confidence is not None:
            require_number(self.confidence, "confidence")
            if not 0 <= self.confidence <= 1:
                raise InputValidationError("Transcript confidence must be in [0, 1].")


@dataclass(frozen=True, slots=True)
class UncertainSpan:
    """Character offsets and known alternatives in the segment or assembled transcript."""

    start: int
    end: int
    alternatives: tuple[str, ...] = ()

    def __post_init__(self) -> None:
        require_integer(self.start, "uncertain span start")
        require_integer(self.end, "uncertain span end", self.start + 1)
        require_text_tuple(self.alternatives, "uncertain alternatives")
        if len(self.alternatives) > 10 or any(len(item) > 2000 for item in self.alternatives):
            raise InputValidationError("Uncertain alternatives exceed the supported bounds.")


@dataclass(frozen=True, slots=True)
class TranscriptSegment:
    """Provider result keyed by ID; partial segments can be replaced by final segments."""

    result_id: str
    start_ms: int
    end_ms: int
    text: str
    is_final: bool
    alternatives: tuple[TranscriptAlternative, ...] = ()
    uncertain_spans: tuple[UncertainSpan, ...] = ()

    def __post_init__(self) -> None:
        require_text(self.result_id, "result_id")
        require_integer(self.start_ms, "segment start_ms")
        require_integer(self.end_ms, "segment end_ms", self.start_ms)
        if not isinstance(self.text, str) or len(self.text) > 2000 or type(self.is_final) is not bool:
            raise InputValidationError("Invalid transcript segment text or final flag.")
        if type(self.alternatives) is not tuple or len(self.alternatives) > 10 or any(not isinstance(item, TranscriptAlternative) for item in self.alternatives):
            raise InputValidationError("Invalid transcript alternatives.")
        if type(self.uncertain_spans) is not tuple or len(self.uncertain_spans) > 64 or any(not isinstance(span, UncertainSpan) or span.end > len(self.text) for span in self.uncertain_spans):
            raise InputValidationError("Transcript uncertain spans exceed the segment text.")


@dataclass(frozen=True, slots=True)
class Transcript:
    """Assembled final text and retained provider alternatives and uncertain offsets."""

    text: str
    segments: tuple[TranscriptSegment, ...]
    uncertain_spans: tuple[UncertainSpan, ...] = ()

    def __post_init__(self) -> None:
        if not isinstance(self.text, str) or len(self.text) > 2000:
            raise InputValidationError("Final transcript exceeds the supported question length.")
        if type(self.segments) is not tuple or any(not isinstance(segment, TranscriptSegment) or not segment.is_final for segment in self.segments):
            raise InputValidationError("Transcript must contain final segments only.")
        require_text_tuple(tuple(segment.result_id for segment in self.segments), "final result IDs")
        if type(self.uncertain_spans) is not tuple or any(not isinstance(span, UncertainSpan) or span.end > len(self.text) for span in self.uncertain_spans):
            raise InputValidationError("Invalid assembled transcript uncertainty offsets.")


@dataclass(frozen=True, slots=True)
class MathSpeechResult:
    """Preserved learner text with an optional clarification for mathematical alternatives."""

    text: str
    clarification: str | None = None

    def __post_init__(self) -> None:
        require_text(self.text, "normalized speech text")
        if self.clarification is not None:
            require_text(self.clarification, "clarification")


EventKind = Literal["partial_transcript", "final_transcript", "speech_started", "endpoint", "answer", "cancelled", "failed", "no_speech"]


@dataclass(frozen=True, slots=True)
class VoiceEvent:
    """Monotonically sequenced application event associated with the frozen selection."""

    session_id: str
    turn_id: str
    sequence: int
    selection_epoch: int
    kind: EventKind
    segment: TranscriptSegment | None = None
    transcript: Transcript | None = None
    answer: Answer | None = None
    reason: str | None = None

    def __post_init__(self) -> None:
        require_text(self.session_id, "session_id")
        require_text(self.turn_id, "turn_id")
        require_integer(self.sequence, "event sequence")
        require_integer(self.selection_epoch, "selection_epoch")
        if self.kind not in ("partial_transcript", "final_transcript", "speech_started", "endpoint", "answer", "cancelled", "failed", "no_speech"):
            raise InputValidationError("Unknown voice event kind.")
        if (self.kind == "partial_transcript") != (isinstance(self.segment, TranscriptSegment) and not self.segment.is_final):
            raise InputValidationError("Partial voice event requires a partial transcript segment.")
        if self.kind != "partial_transcript" and self.segment is not None:
            raise InputValidationError("Unexpected segment payload.")
        if (self.kind == "final_transcript") != isinstance(self.transcript, Transcript):
            raise InputValidationError("Final voice event requires an assembled transcript.")
        if self.kind != "final_transcript" and self.transcript is not None:
            raise InputValidationError("Unexpected transcript payload.")
        if (self.kind == "answer") != isinstance(self.answer, Answer):
            raise InputValidationError("Answer event requires a typed terminal answer.")
        if self.kind != "answer" and self.answer is not None:
            raise InputValidationError("Unexpected answer payload.")
        if self.answer is not None and self.answer.turn_id != self.turn_id:
            raise InputValidationError("Answer event does not match its turn.")
        if self.kind in ("endpoint", "cancelled", "failed", "no_speech"):
            require_text(self.reason, "event reason")
        elif self.reason is not None:
            raise InputValidationError("Unexpected voice event reason.")


@dataclass(frozen=True, slots=True)
class SpeechOutput:
    """Speech-ready text plus optional bounded audio payload for caller playback."""

    text: str
    audio: bytes | None = None
    fallback_reason: str | None = None

    def __post_init__(self) -> None:
        require_text(self.text, "spoken text")
        if self.audio is not None and (type(self.audio) is not bytes or not self.audio):
            raise InputValidationError("Speech audio must contain bytes.")
        if self.fallback_reason is not None:
            require_text(self.fallback_reason, "speech fallback reason")
            if self.audio is not None:
                raise InputValidationError("Speech fallback cannot include audio.")
