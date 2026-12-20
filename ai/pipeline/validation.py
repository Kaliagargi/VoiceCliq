"""Structural checks for existing schema 2.0 dictionaries and provider outputs."""

import json

from .config import PREPARED_SCHEMA_VERSION
from .contracts import Lesson, require_integer, require_number, require_text
from .errors import InputValidationError, OutputValidationError
from .ports import SourceRequest


def validate_prepared_lesson(lesson: dict) -> None:
    """Check the assembled legacy lesson without changing its serialized fields."""
    try:
        if not isinstance(lesson, dict) or lesson.get("schema_version") != PREPARED_SCHEMA_VERSION:
            raise InputValidationError("Expected a schema 2.0 lesson dictionary.")
        for name in ("analysis_version", "language", "mode", "lesson_id"):
            require_text(lesson.get(name), name)
        if not isinstance(lesson.get("notice"), str):
            raise InputValidationError("Lesson notice must be a string.")
        visuals = lesson.get("visuals")
        if not isinstance(visuals, list) or any(not isinstance(visual, dict) for visual in visuals):
            raise InputValidationError("Lesson visuals must be a list of objects.")
        visual_ids = set()
        for visual in visuals:
            require_text(visual.get("id"), "visual ID")
            require_text(visual.get("kind"), "visual kind")
            if visual["id"] in visual_ids or visual.get("review_status") != "verified":
                raise InputValidationError("Duplicate or unverified lesson visual.")
            visual_ids.add(visual["id"])
            if "coefficients" in visual:
                coefficients = visual["coefficients"]
                if not isinstance(coefficients, dict) or not {"a", "h", "k"} <= coefficients.keys():
                    raise InputValidationError("Invalid visual coefficients.")
                for name in ("a", "h", "k"):
                    require_number(coefficients[name], name)
        if lesson.get("source_type") == "pdf":
            pages = lesson.get("pages")
            require_integer(lesson.get("page_count"), "page_count", 1)
            if not isinstance(pages, list) or len(pages) != lesson["page_count"]:
                raise InputValidationError("PDF page count does not match its pages.")
            records = []
            for number, page in enumerate(pages, 1):
                if not isinstance(page, dict) or type(page.get("page")) is not int or page["page"] != number:
                    raise InputValidationError("PDF pages must be consecutive and one-based.")
                blocks = page.get("blocks")
                if not isinstance(blocks, list) or not blocks:
                    raise InputValidationError("PDF pages require navigation blocks.")
                for block in blocks:
                    if not isinstance(block, dict):
                        raise InputValidationError("PDF blocks must be objects.")
                    require_text(block.get("kind"), "block kind")
                    if "text" not in block and "description" not in block:
                        raise InputValidationError("PDF blocks require text or a description.")
                    for name in ("text", "description"):
                        if name in block:
                            require_text(block[name], name)
                    records.append(block)
            skipped = []
        elif lesson.get("source_type") == "youtube":
            require_text(lesson.get("video_id"), "video_id")
            duration = lesson.get("duration_ms")
            if duration is not None:
                require_integer(duration, "duration_ms", 1)
            records = lesson.get("moments")
            skipped = lesson.get("skipped")
            if not isinstance(records, list) or not isinstance(skipped, list):
                raise InputValidationError("Video lessons require moments and skipped lists.")
            previous = -1
            for moment in records:
                if not isinstance(moment, dict):
                    raise InputValidationError("Video moments must be objects.")
                ms = moment.get("observed_ms")
                require_integer(ms, "observed_ms")
                if ms < previous or (duration is not None and ms >= duration):
                    raise InputValidationError("Video observations must be ordered and in bounds.")
                previous = ms
                require_text(moment.get("description"), "description")
                require_text(moment.get("timing_basis"), "timing_basis")
                schedule = moment.get("schedule")
                if (moment.get("decision") != "on_demand" or not isinstance(schedule, dict)
                        or type(schedule.get("start_ms")) is not int or schedule["start_ms"] != ms
                        or schedule.get("policy") != "pause_video"):
                    raise InputValidationError("Invalid video narration schedule.")
            for record in skipped:
                if not isinstance(record, dict):
                    raise InputValidationError("Skipped observations must be objects.")
                require_text(record.get("reason"), "skip reason")
        else:
            raise InputValidationError("Unsupported lesson source type.")
        ids = set()
        for record in records + skipped:
            require_text(record.get("id"), "item ID")
            if record["id"] in ids:
                raise InputValidationError("Duplicate lesson item ID.")
            ids.add(record["id"])
            if "visual_id" in record:
                require_text(record["visual_id"], "visual_id")
                if record["visual_id"] not in visual_ids:
                    raise InputValidationError("Lesson item references an unknown visual.")
        json.dumps(lesson, ensure_ascii=False, allow_nan=False)
    except (InputValidationError, TypeError, ValueError, OverflowError) as exc:
        raise OutputValidationError("Invalid prepared lesson structure or references.") from exc


def validate_live_lesson(lesson: Lesson, request: SourceRequest, source_type: str, video_id: str | None = None) -> None:
    """Check live adapter output scope, requested source, identity and resource bounds."""
    if not isinstance(lesson, Lesson):
        raise OutputValidationError("Live adapter must return a typed Lesson manifest.")
    if (lesson.lesson_id != request.lesson_id or lesson.owner_scope != request.context.owner_scope
            or lesson.source_type != source_type or lesson.language != request.context.language
            or lesson.analysis_version != request.config.analysis_version):
        raise OutputValidationError("Live lesson does not match the authorised analysis request.")
    if source_type == "pdf":
        if len(lesson.pages) > request.config.max_pdf_pages:
            raise OutputValidationError("Live PDF exceeds the configured page limit.")
        for page in lesson.pages:
            if sum(len(block.text or "") for block in page.blocks) > request.config.max_page_chars:
                raise OutputValidationError("Live PDF page exceeds the configured text limit.")
    elif source_type == "youtube":
        if lesson.video_id != video_id or lesson.duration_ms > request.config.max_video_ms:
            raise OutputValidationError("Live video does not match the requested ID or duration limit.")
    else:
        raise OutputValidationError("Unsupported live lesson source.")
