"""Bounded raw PCM frame validation and optional local energy endpoint detection."""

import math
import struct
from dataclasses import dataclass
from typing import Literal

from ..contracts import AudioSpec, require_integer
from ..errors import InputValidationError
from .contracts import VoicePolicy
from .errors import AudioFrameError


@dataclass(frozen=True, slots=True)
class FrameState:
    """Sequence cursor and amount of accepted audio; raw audio is never stored here."""

    next_sequence: int = 0
    total_bytes: int = 0
    partial_received: bool = False

    def __post_init__(self) -> None:
        require_integer(self.next_sequence, "next audio sequence")
        require_integer(self.total_bytes, "total audio bytes")
        if type(self.partial_received) is not bool or self.total_bytes % 2:
            raise InputValidationError("Invalid audio frame state.")


@dataclass(frozen=True, slots=True)
class FrameDecision:
    """Accepted or duplicate frame disposition and the advanced immutable cursor."""

    accepted: bool
    state: FrameState


def validate_frame(spec: AudioSpec, sequence: int, pcm: bytes, state: FrameState,
                   policy: VoicePolicy) -> FrameDecision:
    """Validate sequential PCM, allow one short final frame, and enforce the recording budget."""
    if not isinstance(spec, AudioSpec) or not isinstance(state, FrameState) or not isinstance(policy, VoicePolicy):
        raise AudioFrameError("Invalid audio transport configuration.")
    if type(sequence) is not int or sequence < 0:
        raise AudioFrameError("Audio sequence must be a non-negative integer.")
    if sequence < state.next_sequence:
        return FrameDecision(False, state)
    if sequence != state.next_sequence:
        raise AudioFrameError("Missing audio frame; recording cannot continue.")
    if state.partial_received:
        raise AudioFrameError("A short final frame cannot be followed by more audio.")
    if type(pcm) is not bytes or not pcm or len(pcm) % 2 or len(pcm) > spec.frame_bytes:
        raise AudioFrameError("Audio frames require even-length raw signed PCM within the agreed frame size.")
    if sequence == 0 and pcm[:4] == b"RIFF" and pcm[8:12] == b"WAVE":
        raise AudioFrameError("WAV headers are not allowed in the raw PCM transport.")
    total = state.total_bytes + len(pcm)
    limit = spec.sample_rate_hz * spec.channels * 2 * policy.max_audio_seconds
    if total > limit:
        raise AudioFrameError("Recording exceeds the configured audio duration.")
    return FrameDecision(True, FrameState(sequence + 1, total, len(pcm) < spec.frame_bytes))


@dataclass(frozen=True, slots=True)
class SpeechState:
    """Heuristic local speech detection counters measured in complete PCM samples."""

    samples: int = 0
    silent_samples: int = 0
    heard_speech: bool = False

    def __post_init__(self) -> None:
        require_integer(self.samples, "speech samples")
        require_integer(self.silent_samples, "silent samples")
        if self.silent_samples > self.samples or type(self.heard_speech) is not bool:
            raise InputValidationError("Invalid speech detector state.")


@dataclass(frozen=True, slots=True)
class SpeechDetection:
    state: SpeechState
    event: Literal["speech_started", "continue", "end", "no_speech"]
    reason: str | None = None


def detect_speech(pcm: bytes, spec: AudioSpec, state: SpeechState, policy: VoicePolicy) -> SpeechDetection:
    """Estimate speech activity using PCM RMS, with optional silence endpoint and hard max duration."""
    if not isinstance(spec, AudioSpec) or not isinstance(state, SpeechState) or not isinstance(policy, VoicePolicy):
        raise AudioFrameError("Invalid endpoint detector configuration.")
    if type(pcm) is not bytes or not pcm or len(pcm) % 2 or len(pcm) > spec.frame_bytes:
        raise AudioFrameError("Speech detection requires validated non-empty PCM.")
    count = len(pcm) // 2
    rms = math.sqrt(sum(sample[0] ** 2 for sample in struct.iter_unpack("<h", pcm)) / count)
    active = rms >= policy.rms_threshold
    heard = state.heard_speech or active
    updated = SpeechState(state.samples + count, 0 if active else state.silent_samples + count, heard)
    if updated.samples >= spec.sample_rate_hz * policy.max_audio_seconds:
        return SpeechDetection(updated, "end", "max_duration")
    if policy.auto_endpoint:
        if not heard and updated.samples * 1000 >= spec.sample_rate_hz * policy.no_speech_timeout_ms:
            return SpeechDetection(updated, "no_speech", "no_speech_timeout")
        if heard and updated.silent_samples * 1000 >= spec.sample_rate_hz * policy.trailing_silence_ms:
            return SpeechDetection(updated, "end", "trailing_silence")
    return SpeechDetection(updated, "speech_started" if active and not state.heard_speech else "continue")
