"""FFprobe inspection of the downloaded file. Arguments are passed as a list; no shell is involved."""

from __future__ import annotations

import json
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

from .errors import ServiceError

ALLOWED_FORMATS = {"mov,mp4,m4a,3gp,3g2,mj2", "matroska,webm"}


@dataclass(frozen=True)
class ProbeResult:
    duration_ms: int
    has_audio: bool
    width: int
    height: int
    format_name: str


def probe(path: Path, timeout_seconds: int = 60) -> ProbeResult:
    binary = shutil.which("ffprobe")
    if not binary:
        raise ServiceError("FFPROBE_MISSING", "The media inspection tool is not installed on the AI service.", 503)
    try:
        completed = subprocess.run(
            [binary, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", "--", str(path)],
            capture_output=True, timeout=timeout_seconds, check=False)
    except subprocess.TimeoutExpired as exc:
        raise ServiceError("VIDEO_UNREADABLE", "The video could not be inspected in time.", 422,
                           retryable=False) from exc
    if completed.returncode != 0:
        raise ServiceError("VIDEO_UNREADABLE", "The file is not a readable video (corrupt or unsupported codec).",
                           422, retryable=False)
    try:
        info = json.loads(completed.stdout or b"{}")
    except ValueError as exc:
        raise ServiceError("VIDEO_UNREADABLE", "The video metadata could not be read.", 422,
                           retryable=False) from exc
    streams = info.get("streams") or []
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    fmt = (info.get("format") or {})
    if video is None:
        raise ServiceError("VIDEO_NO_VIDEO_STREAM", "The file has no video stream.", 422, retryable=False)
    if fmt.get("format_name") not in ALLOWED_FORMATS:
        raise ServiceError("VIDEO_UNSUPPORTED_FORMAT", "Only MP4, MOV and WebM videos are supported.", 422,
                           retryable=False)
    try:
        duration = float(fmt.get("duration") or video.get("duration") or 0)
    except ValueError:
        duration = 0.0
    if duration <= 0:
        raise ServiceError("VIDEO_UNREADABLE", "The video duration could not be determined.", 422, retryable=False)
    return ProbeResult(int(duration * 1000), any(s.get("codec_type") == "audio" for s in streams),
                       int(video.get("width") or 0), int(video.get("height") or 0), fmt.get("format_name", ""))
