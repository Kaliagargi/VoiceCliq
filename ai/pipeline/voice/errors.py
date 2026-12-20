"""Typed failures specific to voice capture, transcription and turn lifecycle."""

from ..errors import PipelineError


class VoiceError(PipelineError):
    """A recoverable voice interaction failure."""


class AudioFrameError(VoiceError):
    """Raw audio format, sequence or recording budget was violated."""


class VoiceTurnError(VoiceError):
    """A voice turn is unavailable or its requested transition is invalid."""
