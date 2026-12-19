"""File-backed human review queue implementing ReviewPort.

A model never approves its own output (design §2). During analysis every OCR span or figure
candidate is looked up by a content key. With a recorded human decision the queue returns it;
otherwise the candidate is written to the pending folder (summary JSON plus the exact crop image
the model saw) and approve() returns False, so the claim is published only as 'proposed'.

After a person records decisions (`python -m pipeline.review`), re-running the analysis publishes
the approved claims. The queue's `version` changes with the decisions, so the graph store builds a
new revision instead of reusing the previous one.

Storage is local and git-ignored (default ./review_data). It holds document crops; treat it as
private source data.
"""

from __future__ import annotations

import json
from dataclasses import asdict, is_dataclass
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path

from ..errors import InputValidationError
from ..live.pdf import CropRef, FigureCandidate, Span
from ..ports import SourceRequest
from ..adapters.png import encode_rgb_png

DECISIONS = "decisions.json"


def candidate_key(candidate: object, crop: CropRef) -> str:
    """Stable identity of a proposal: its content plus the exact crop it was read from."""
    if not is_dataclass(candidate):
        raise InputValidationError("Review candidates must be typed records.")
    body = asdict(candidate)
    body.pop("review", None)  # the review state itself is not part of the claim
    digest = sha256(json.dumps({"kind": type(candidate).__name__, "candidate": body, "page": crop.page,
                                "box": list(crop.box)}, sort_keys=True, default=str).encode())
    digest.update(sha256(crop.pixels).digest())
    return digest.hexdigest()[:24]


def highlight(crop: CropRef, box: tuple[float, float, float, float], thickness: int = 3) -> bytes:
    """Copy of the crop with a red rectangle around a box given in 0-1 crop coordinates."""
    data = bytearray(crop.pixels)
    x0, y0 = int(box[0] * (crop.width - 1)), int(box[1] * (crop.height - 1))
    x1, y1 = int(box[2] * (crop.width - 1)), int(box[3] * (crop.height - 1))

    def paint(x: int, y: int) -> None:
        if 0 <= x < crop.width and 0 <= y < crop.height:
            i = y * crop.stride + x * 3
            data[i:i + 3] = b"\xe0\x10\x10"

    for t in range(thickness):
        for x in range(x0 - t, x1 + t + 1):
            paint(x, y0 - t)
            paint(x, y1 + t)
        for y in range(y0 - t, y1 + t + 1):
            paint(x0 - t, y)
            paint(x1 + t, y)
    return bytes(data)


def summarise(candidate: object) -> dict:
    """Readable summary for the reviewer."""
    if isinstance(candidate, Span):
        return {"type": "ocr_text", "text": candidate.text, "box_in_crop_or_page": list(candidate.box)}
    if isinstance(candidate, FigureCandidate):
        return {"type": "visual", "description": candidate.description, "labels": list(candidate.labels),
                "axes": list(candidate.axes), "series": [list(p) for p in candidate.series],
                "series_units": [list(p) for p in candidate.series_units], "arrows": [list(p) for p in candidate.arrows],
                "cells": [{"row": c.row, "column": c.column, "text": c.text, "unit": c.unit,
                           "row_header": c.row_header, "column_header": c.column_header} for c in candidate.cells]}
    return {"type": type(candidate).__name__}


class FileReviewQueue:
    """ReviewPort whose decisions come only from a person via the review CLI."""

    def __init__(self, root: str | Path = "review_data") -> None:
        self.root = Path(root)
        self.pending_dir = self.root / "pending"
        self.pending_dir.mkdir(parents=True, exist_ok=True)
        self._decisions = self._load()

    def _load(self) -> dict:
        path = self.root / DECISIONS
        if not path.exists():
            return {}
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise InputValidationError("Review decisions file is malformed.")
        return data

    @property
    def version(self) -> str:
        """Changes whenever a decision is recorded, forcing a fresh graph revision."""
        payload = json.dumps({k: v.get("decision") for k, v in sorted(self._decisions.items())}, sort_keys=True)
        return "human-file:" + sha256(payload.encode()).hexdigest()[:16]

    def approve(self, candidate: object, crop: CropRef, request: SourceRequest) -> bool:
        key = candidate_key(candidate, crop)
        decision = self._decisions.get(key, {}).get("decision")
        if decision in ("approved", "rejected"):
            return decision == "approved"
        item = {"key": key, "lesson_id": request.lesson_id, "page": crop.page, "crop_box": list(crop.box),
                "candidate": summarise(candidate), "image": f"{key}.png"}
        (self.pending_dir / f"{key}.json").write_text(json.dumps(item, indent=2, ensure_ascii=False), encoding="utf-8")
        image = self.pending_dir / f"{key}.png"
        if not image.exists():
            pixels = crop.pixels
            if isinstance(candidate, Span) and all(0 <= v <= 1 for v in candidate.box):
                pixels = highlight(crop, candidate.box)  # show exactly which line is being reviewed
            image.write_bytes(encode_rgb_png(crop.width, crop.height, crop.stride, pixels))
        return False

    def clear_undecided(self, lesson_id: str | None = None) -> int:
        """Remove stale undecided items (e.g. before re-analysis); recorded decisions are kept."""
        removed = 0
        for path in self.pending_dir.glob("*.json"):
            item = json.loads(path.read_text(encoding="utf-8"))
            if item["key"] in self._decisions or (lesson_id is not None and item.get("lesson_id") != lesson_id):
                continue
            path.unlink()
            (self.pending_dir / f"{item['key']}.png").unlink(missing_ok=True)  # images are named by key
            removed += 1
        return removed

    def review_fact(self, ref, observation, modality: str, text: str, request: SourceRequest) -> str:
        """VideoReviewPort: a recorded human decision, or 'proposed' (pending) with a timestamped review item."""
        start, end = observation.location.time_ms, observation.location.end_ms
        key = sha256(json.dumps(["video_fact", ref.metadata.video_id, ref.metadata.source_version, observation.track_id,
                                 observation.state_id, start, end, modality, text]).encode()).hexdigest()[:24]
        decision = self._decisions.get(key, {}).get("decision")
        if decision in ("approved", "rejected"):
            return "accepted" if decision == "approved" else "rejected"
        item = {"key": key, "lesson_id": request.lesson_id, "page": 0, "crop_box": [], "image": None,
                "candidate": {"type": "video_fact", "modality": modality, "text": text, "start_ms": start, "end_ms": end,
                              "track_id": observation.track_id, "state_id": observation.state_id,
                              "uncertain": observation.uncertain, "relevance": observation.relevance,
                              "link": f"https://www.youtube.com/watch?v={ref.metadata.video_id}&t={start // 1000}s"}}
        (self.pending_dir / f"{key}.json").write_text(json.dumps(item, indent=2, ensure_ascii=False), encoding="utf-8")
        return "proposed"

    # Used by the CLI -------------------------------------------------------------------------

    def pending(self) -> list[dict]:
        items = []
        for path in sorted(self.pending_dir.glob("*.json")):
            item = json.loads(path.read_text(encoding="utf-8"))
            if item["key"] not in self._decisions:
                items.append(item)
        return items

    def decide(self, keys: list[str], decision: str, reviewer: str) -> int:
        if decision not in ("approved", "rejected"):
            raise InputValidationError("Decision must be approved or rejected.")
        if not reviewer or not reviewer.strip():
            raise InputValidationError("A reviewer name is required.")
        known = {item["key"] for item in self.pending()} | set(self._decisions)
        unknown = [k for k in keys if k not in known]
        if unknown:
            raise InputValidationError("Unknown review keys: " + ", ".join(unknown))
        now = datetime.now(timezone.utc).isoformat(timespec="seconds")
        for key in keys:
            self._decisions[key] = {"decision": decision, "reviewer": reviewer.strip(), "at": now}
        (self.root / DECISIONS).write_text(json.dumps(self._decisions, indent=2, sort_keys=True), encoding="utf-8")
        return len(keys)
