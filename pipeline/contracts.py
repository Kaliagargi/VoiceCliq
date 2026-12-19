"""Typed live boundary records. Prepared dictionaries retain schema 2.0."""

import json
import math
from dataclasses import asdict, dataclass, is_dataclass
from typing import Literal

from .errors import AccessDeniedError, InputValidationError


def require_text(value: str, name: str) -> None:
    """Require a non-blank string without altering the source spelling."""
    if not isinstance(value, str) or not value.strip():
        raise InputValidationError(f"{name} must be a non-empty string.")


def require_integer(value: int, name: str, minimum: int = 0) -> None:
    """Require a genuine integer at or above the specified boundary."""
    if type(value) is not int or value < minimum:
        raise InputValidationError(f"{name} must be an integer >= {minimum}.")


def require_number(value: int | float, name: str) -> None:
    """Reject booleans, non-numeric values and non-finite coordinates."""
    if type(value) not in (int, float) or (type(value) is float and not math.isfinite(value)):
        raise InputValidationError(f"{name} must be a finite number.")


def require_text_tuple(values: tuple[str, ...], name: str, *, unique: bool = True) -> None:
    """Validate an immutable sequence of non-empty strings and optional uniqueness."""
    if type(values) is not tuple:
        raise InputValidationError(f"{name} must be a tuple.")
    for value in values:
        require_text(value, name)
    if unique and len(set(values)) != len(values):
        raise InputValidationError(f"{name} contains duplicate entries.")


def record_dict(record: object) -> dict:
    """Convert a dataclass instance into a JSON-ready dictionary with arrays."""
    if not is_dataclass(record) or isinstance(record, type):
        raise InputValidationError("Expected a typed record instance.")
    try:
        return json.loads(json.dumps(asdict(record), ensure_ascii=False, allow_nan=False))
    except (TypeError, ValueError, OverflowError) as exc:
        raise InputValidationError("Record is not valid JSON data.") from exc


@dataclass(frozen=True, slots=True)
class PdfLocation:
    """One-based physical page and optional upright, normalized bounding box."""

    page: int
    block_id: str
    bbox: tuple[float, float, float, float] | None = None

    def __post_init__(self) -> None:
        """Validate the page, anchor and non-empty rectangle in [0, 1]."""
        require_integer(self.page, "page", 1)
        require_text(self.block_id, "block_id")
        if self.bbox is None:
            return
        if type(self.bbox) is not tuple or len(self.bbox) != 4:
            raise InputValidationError("bbox must contain four coordinates.")
        for coordinate in self.bbox:
            require_number(coordinate, "bbox coordinate")
        left, top, right, bottom = self.bbox
        if not (0 <= left < right <= 1 and 0 <= top < bottom <= 1):
            raise InputValidationError("bbox must be an upright, non-empty rectangle in [0, 1].")


@dataclass(frozen=True, slots=True)
class VideoLocation:
    """Video position in absolute integer milliseconds from the source start."""

    time_ms: int
    end_ms: int | None = None

    def __post_init__(self) -> None:
        """Validate the absolute time and optional ordered end boundary."""
        require_integer(self.time_ms, "time_ms")
        if self.end_ms is not None:
            require_integer(self.end_ms, "end_ms", self.time_ms)


Location = PdfLocation | VideoLocation


@dataclass(frozen=True, slots=True)
class RequestContext:
    """Authorised scope supplied by a caller, never inferred from learner text."""

    owner_scope: str
    session_id: str
    allowed_lesson_ids: tuple[str, ...]
    language: str
    request_id: str

    def __post_init__(self) -> None:
        """Validate identity and the explicit per-request lesson allowlist."""
        for name in ("owner_scope", "session_id", "language", "request_id"):
            require_text(getattr(self, name), name)
        require_text_tuple(self.allowed_lesson_ids, "allowed_lesson_ids")

    def require_lesson(self, lesson_id: str, owner_scope: str) -> None:
        """Deny a read lacking either owner or lesson authorization."""
        require_text(lesson_id, "lesson_id")
        require_text(owner_scope, "owner_scope")
        if owner_scope != self.owner_scope or lesson_id not in self.allowed_lesson_ids:
            raise AccessDeniedError("Lesson is outside the authorised scope.")


@dataclass(frozen=True, slots=True)
class Focus:
    """Immutable selection captured before a learner question begins."""

    lesson_id: str
    revision: str
    item_id: str
    location: Location
    selection_epoch: int
    visual_id: str | None = None
    cursor_x: float | None = None

    def __post_init__(self) -> None:
        """Validate selection identifiers and preserve a cursor at x=0."""
        for name in ("lesson_id", "revision", "item_id"):
            require_text(getattr(self, name), name)
        if not isinstance(self.location, (PdfLocation, VideoLocation)):
            raise InputValidationError("Focus requires a source location.")
        if isinstance(self.location, PdfLocation) and self.location.block_id != self.item_id:
            raise InputValidationError("Focus item does not match the PDF block.")
        require_integer(self.selection_epoch, "selection_epoch")
        if self.visual_id is not None:
            require_text(self.visual_id, "visual_id")
        if self.cursor_x is not None:
            require_number(self.cursor_x, "cursor_x")


@dataclass(frozen=True, slots=True)
class Evidence:
    """A traceable source region with method, model and review provenance."""

    id: str
    location: Location
    source_revision: str
    extraction_method: str
    model_version: str
    review_state: Literal["proposed", "accepted", "disputed", "rejected"]
    raw_text: str | None = None
    crop_ref: str | None = None
    timing_basis: str | None = None
    modality: Literal["spoken", "visible", "derived"] | None = None

    def __post_init__(self) -> None:
        """Require real evidence content, known review state and video provenance."""
        for name in ("id", "source_revision", "extraction_method", "model_version"):
            require_text(getattr(self, name), name)
        if not isinstance(self.location, (PdfLocation, VideoLocation)):
            raise InputValidationError("Evidence requires a source location.")
        if self.review_state not in ("proposed", "accepted", "disputed", "rejected"):
            raise InputValidationError("Invalid evidence review state.")
        if self.raw_text is None and self.crop_ref is None:
            raise InputValidationError("Evidence requires raw text or a crop reference.")
        for name in ("raw_text", "crop_ref"):
            value = getattr(self, name)
            if value is not None:
                require_text(value, name)
        if isinstance(self.location, VideoLocation):
            require_text(self.timing_basis, "timing_basis")
            if self.modality not in ("spoken", "visible", "derived"):
                raise InputValidationError("Video evidence requires a known modality.")
        elif self.timing_basis is not None or self.modality is not None:
            raise InputValidationError("Video provenance belongs to video evidence.")


@dataclass(frozen=True, slots=True)
class Claim:
    """Typed evidence-linked candidate relation or literal, with explicit review status."""

    id: str
    subject: str
    predicate: str
    object: str | int | float | bool
    evidence_ids: tuple[str, ...]
    status: Literal["proposed", "accepted", "disputed", "rejected"]
    qualifiers: tuple[str, ...] = ()

    def __post_init__(self) -> None:
        """Validate claim shape; graph-level review and references are Phase 2 duties."""
        for name in ("id", "subject", "predicate"):
            require_text(getattr(self, name), name)
        if isinstance(self.object, str):
            require_text(self.object, "object")
        elif type(self.object) is not bool:
            require_number(self.object, "object")
        require_text_tuple(self.evidence_ids, "evidence_ids")
        if not self.evidence_ids:
            raise InputValidationError("A claim requires supporting evidence IDs.")
        if self.status not in ("proposed", "accepted", "disputed", "rejected"):
            raise InputValidationError("Invalid claim status.")
        require_text_tuple(self.qualifiers, "qualifiers", unique=False)


@dataclass(frozen=True, slots=True)
class EvidenceLink:
    """A citation pointing to a source region in a pinned revision."""

    evidence_id: str
    location: Location
    source_revision: str

    def __post_init__(self) -> None:
        """Validate a source-specific citation with an explicit revision."""
        require_text(self.evidence_id, "evidence_id")
        require_text(self.source_revision, "source_revision")
        if not isinstance(self.location, (PdfLocation, VideoLocation)):
            raise InputValidationError("Citation requires a source location.")


@dataclass(frozen=True, slots=True)
class Answer:
    """Typed question result; only a grounded answered status is certain."""

    turn_id: str
    status: Literal["answered", "clarify", "insufficient", "cancelled", "failed"]
    answer: str | None
    spoken_text: str | None
    uncertain: bool
    citations: tuple[EvidenceLink, ...]
    derivation: tuple[str, ...]
    revision: str
    clarification: str | None = None

    def __post_init__(self) -> None:
        """Validate status semantics, evidence shape and pinned citation revisions."""
        require_text(self.turn_id, "turn_id")
        require_text(self.revision, "revision")
        if self.status not in ("answered", "clarify", "insufficient", "cancelled", "failed"):
            raise InputValidationError("Invalid answer status.")
        if type(self.uncertain) is not bool or self.uncertain != (self.status != "answered"):
            raise InputValidationError("Only answered results are certain.")
        for name in ("answer", "spoken_text", "clarification"):
            value = getattr(self, name)
            if value is not None:
                require_text(value, name)
        if type(self.citations) is not tuple or any(not isinstance(link, EvidenceLink) for link in self.citations):
            raise InputValidationError("Answer citations must be EvidenceLinks.")
        if any(link.source_revision != self.revision for link in self.citations):
            raise InputValidationError("Answer citations must use the pinned revision.")
        require_text_tuple(self.derivation, "derivation", unique=False)
        if self.status == "answered" and (self.answer is None or self.spoken_text is None or not self.citations):
            raise InputValidationError("Answered results require text, spoken text and evidence.")
        if (self.status == "clarify") != (self.clarification is not None):
            raise InputValidationError("Clarification text is required only for clarify status.")


@dataclass(frozen=True, slots=True)
class AudioSpec:
    """The initial transport format for raw audio frames."""

    encoding: str = "pcm_s16le"
    channels: int = 1
    sample_rate_hz: int = 16_000
    frame_ms: int = 100

    def __post_init__(self) -> None:
        """Reject formats outside the initial agreed PCM contract."""
        if (self.encoding, self.channels, self.sample_rate_hz, self.frame_ms) != ("pcm_s16le", 1, 16_000, 100):
            raise InputValidationError("Expected 16 kHz mono pcm_s16le with 100 ms frames.")
        for name in ("channels", "sample_rate_hz", "frame_ms"):
            require_integer(getattr(self, name), name, 1)

    @property
    def frame_bytes(self) -> int:
        """Return the size of a full frame of two-byte PCM samples."""
        return self.sample_rate_hz * self.frame_ms // 1000 * self.channels * 2


@dataclass(frozen=True, slots=True)
class TurnMemory:
    """Short-lived resolved semantics, scoped to a single lesson revision."""

    session_id: str
    lesson_id: str
    revision: str
    previous_resolved_entities: tuple[str, ...]
    previous_operation: str
    last_x: float | None
    expires_at: float

    def __post_init__(self) -> None:
        """Validate bindings and finite expiry expressed as Unix seconds."""
        for name in ("session_id", "lesson_id", "revision", "previous_operation"):
            require_text(getattr(self, name), name)
        require_text_tuple(self.previous_resolved_entities, "previous_resolved_entities")
        if self.last_x is not None:
            require_number(self.last_x, "last_x")
        require_number(self.expires_at, "expires_at")
        if self.expires_at <= 0:
            raise InputValidationError("Memory expiry must be positive Unix seconds.")
