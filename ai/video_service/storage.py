"""Private object storage access for the AI service.

STORAGE_MODE=s3 (default): read from the private bucket with the AWS SDK credential chain
(IAM task role on AWS, a named profile locally). Credentials are never passed in requests.

STORAGE_MODE=backend-mock: local development only. Reads objects that the Express backend keeps
in memory when USE_MOCK_AWS=true, through its internal mock-object route.
"""

from __future__ import annotations

import json
import os
import re
import urllib.parse
from pathlib import Path

import httpx

from .errors import ServiceError

_SAFE_KEY = re.compile(r"^[A-Za-z0-9_\-./]+$")


def _check_key(key: str, prefixes: tuple[str, ...]) -> str:
    if not key or len(key) > 1024 or not _SAFE_KEY.match(key) or ".." in key or key.startswith("/"):
        raise ServiceError("INVALID_OBJECT_KEY", "The storage reference is not valid.", 422, retryable=False)
    if not key.startswith(prefixes):
        raise ServiceError("INVALID_OBJECT_KEY", "The storage reference is outside the allowed area.", 422,
                           retryable=False)
    return key


class ObjectStorage:
    def __init__(self, env: dict[str, str] | None = None) -> None:
        env = dict(os.environ if env is None else env)
        self.mode = env.get("STORAGE_MODE", "s3")
        self.bucket = env.get("AWS_S3_BUCKET", "")
        self.region = env.get("AWS_REGION", "ap-south-1")
        self.backend_url = env.get("BACKEND_INTERNAL_URL", "http://localhost:4000").rstrip("/")
        self.max_bytes = int(env.get("MAX_VIDEO_BYTES", str(500 * 1024 * 1024)))
        if self.mode not in ("s3", "backend-mock"):
            raise ServiceError("STORAGE_NOT_CONFIGURED", "STORAGE_MODE must be s3 or backend-mock.", 503)
        if self.mode == "s3" and not self.bucket:
            raise ServiceError("STORAGE_NOT_CONFIGURED", "AWS_S3_BUCKET is not set.", 503)
        self._s3 = None

    def _client(self):
        if self._s3 is None:
            try:
                import boto3
            except ImportError as exc:  # pragma: no cover - dependency is in requirements.txt
                raise ServiceError("STORAGE_NOT_CONFIGURED", "boto3 is not installed.", 503) from exc
            self._s3 = boto3.client("s3", region_name=self.region)
        return self._s3

    def download(self, key: str, destination: Path, prefixes: tuple[str, ...] = ("uploads/",)) -> int:
        """Stream an object to a local file, refusing anything above MAX_VIDEO_BYTES."""
        _check_key(key, prefixes)
        written = 0
        with open(destination, "wb") as handle:
            for chunk in self._stream(key):
                written += len(chunk)
                if written > self.max_bytes:
                    raise ServiceError("VIDEO_TOO_LARGE", "The video exceeds the configured size limit.", 422,
                                       retryable=False)
                handle.write(chunk)
        if written == 0:
            raise ServiceError("VIDEO_EMPTY", "The uploaded video is empty.", 422, retryable=False)
        return written

    def read_json(self, key: str, prefixes: tuple[str, ...] = ("processed/",)) -> dict:
        _check_key(key, prefixes)
        data = b"".join(self._stream(key, limit=20 * 1024 * 1024))
        try:
            value = json.loads(data.decode("utf-8"))
        except (UnicodeDecodeError, ValueError) as exc:
            raise ServiceError("TRANSCRIPT_INVALID", "The stored transcript is not valid JSON.", 422,
                               retryable=False) from exc
        if not isinstance(value, dict):
            raise ServiceError("TRANSCRIPT_INVALID", "The stored transcript has an unexpected shape.", 422,
                               retryable=False)
        return value

    def _stream(self, key: str, limit: int | None = None):
        total = 0
        if self.mode == "s3":
            try:
                body = self._client().get_object(Bucket=self.bucket, Key=key)["Body"]
            except Exception as exc:
                code = getattr(exc, "response", {}).get("Error", {}).get("Code", "")
                if code in ("NoSuchKey", "404"):
                    raise ServiceError("OBJECT_NOT_FOUND", "A required stored object was not found.", 404,
                                       retryable=False) from exc
                raise ServiceError("STORAGE_UNAVAILABLE", "Private storage could not be read.", 503) from exc
            for chunk in body.iter_chunks(1024 * 1024):
                total += len(chunk)
                if limit and total > limit:
                    raise ServiceError("OBJECT_TOO_LARGE", "A stored object exceeds its size limit.", 422,
                                       retryable=False)
                yield chunk
            return
        url = f"{self.backend_url}/api/internal/mock-object/{urllib.parse.quote(key, safe='')}"
        try:
            with httpx.stream("GET", url, timeout=60) as response:
                if response.status_code == 404:
                    raise ServiceError("OBJECT_NOT_FOUND", "A required stored object was not found.", 404,
                                       retryable=False)
                response.raise_for_status()
                for chunk in response.iter_bytes():
                    total += len(chunk)
                    if limit and total > limit:
                        raise ServiceError("OBJECT_TOO_LARGE", "A stored object exceeds its size limit.", 422,
                                           retryable=False)
                    yield chunk
        except httpx.HTTPError as exc:
            raise ServiceError("STORAGE_UNAVAILABLE", "Development storage could not be read.", 503) from exc
