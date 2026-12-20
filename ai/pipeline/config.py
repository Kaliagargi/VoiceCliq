"""Versioned execution configuration; credentials belong to provider adapters."""

import os
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Literal
from .errors import ConfigurationError

PREPARED_SCHEMA_VERSION = "2.0"
LIVE_SCHEMA_VERSION = "2.1"
PREPARED_ANALYSIS_VERSION = "pipeline-1"
LIVE_ANALYSIS_VERSION = "pipeline-2"
MAX_PDF_BYTES = 20 * 1024 * 1024
MAX_PDF_PAGES = 20
MAX_PAGE_CHARS = 50_000


@dataclass(frozen=True, slots=True)
class PipelineConfig:
    """Explicit execution mode, analysis version, model identifiers and resource limits."""

    mode: Literal["prepared", "live"] = "prepared"
    analysis_version: str = LIVE_ANALYSIS_VERSION
    pdf_model: str | None = None
    video_model: str | None = None
    intent_model: str | None = None
    speech_model: str | None = None
    tts_model: str | None = None
    max_pdf_bytes: int = MAX_PDF_BYTES
    max_pdf_pages: int = MAX_PDF_PAGES
    max_page_chars: int = MAX_PAGE_CHARS
    max_video_ms: int = 30 * 60 * 1000
    max_audio_seconds: int = 30
    max_plan_steps: int = 12
    provider_timeout_seconds: int = 60

    def __post_init__(self) -> None:
        """Reject unsupported modes, blank identifiers and invalid resource limits."""
        if self.mode not in ("prepared", "live"):
            raise ConfigurationError("Choose prepared or live execution mode.")

        for name in ("analysis_version", "pdf_model", "video_model", "intent_model", "speech_model", "tts_model"):
            value = getattr(self, name)
            if value is None and name != "analysis_version":
                continue
            if not isinstance(value, str) or not value.strip():
                raise ConfigurationError(f"{name} must be a non-empty string.")
        for name in (
            "max_pdf_bytes", "max_pdf_pages", "max_page_chars", "max_video_ms",
            "max_audio_seconds", "max_plan_steps", "provider_timeout_seconds",
        ):
            value = getattr(self, name)
            if type(value) is not int or value <= 0:
                raise ConfigurationError(f"{name} must be a positive integer.")

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> "PipelineConfig":
        """Read only DrishtiAI configuration keys from an environment mapping."""
        values = os.environ if env is None else env
        defaults = cls()
        kwargs = {}
        for name in cls.__dataclass_fields__:
            key = f"DRISHTIAI_{name.upper()}"
            if key not in values:
                continue
            raw = values[key]
            default = getattr(defaults, name)
            if type(default) is int:
                try:
                    kwargs[name] = int(raw)
                except (TypeError, ValueError) as exc:
                    raise ConfigurationError(f"{key} must be an integer.") from exc
            elif raw == "" and default is None:
                kwargs[name] = None
            else:
                kwargs[name] = raw
        return cls(**kwargs)
