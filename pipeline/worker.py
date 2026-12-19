"""Source-specific pipelines converge on one versioned lesson."""
from copy import deepcopy
from .sources import extract_pdf
from .config import PREPARED_ANALYSIS_VERSION, PREPARED_SCHEMA_VERSION
from .errors import OutputValidationError
from .validation import validate_prepared_lesson


def attach(record: dict, visuals: dict[str, dict], source_field: str, source_id: str) -> None:
    """Attach a prepared visual, rejecting contradictory duplicate visual identities."""
    visual = record.pop("visual", None)
    if visual is None:
        return
    if not isinstance(visual, dict):
        raise OutputValidationError("Provider visual must be an object.")
    if visual.get("review_status") != "verified":
        record["review_status"] = "unclear"
        record.pop("visual_id", None)
        return
    if not isinstance(visual.get("id"), str) or not visual["id"].strip():
        raise OutputValidationError("Provider visual requires a stable ID.")
    if any(not isinstance(name, str) for name in visual):
        raise OutputValidationError("Visual properties must have string keys.")
    v = deepcopy({k: value for k, value in visual.items() if not k.startswith("source_")})
    key = v["id"]
    if "visual_id" in record and record["visual_id"] != key:
        raise OutputValidationError("Provider supplied conflicting visual IDs.")
    if key in visuals:
        existing = {name: value for name, value in visuals[key].items() if not name.startswith("source_")}
        if existing != v:
            raise OutputValidationError("Conflicting claims for the same prepared visual ID.")
    v[source_field] = source_id
    record["visual_id"] = key
    visuals.setdefault(key, v)


def timeline(key, provider, stage):
    """Assemble ordered prepared observations after validating provider fields."""
    stage("observe_video")
    observations = provider.observe(key)
    if not isinstance(observations, list):
        raise OutputValidationError("Provider observations must be a list.")
    seen = set()
    for obs in observations:
        if not isinstance(obs, dict) or not isinstance(obs.get("id"), str) or not obs["id"].strip():
            raise OutputValidationError("Provider observation requires an ID.")
        if obs["id"] in seen:
            raise OutputValidationError("Duplicate observation ID.")
        seen.add(obs["id"])
        if type(obs.get("ms")) is not int or obs["ms"] < 0:
            raise OutputValidationError("Invalid timestamp.")
        basis = obs.get("timing_basis", "publisher_chapter")
        if not isinstance(basis, str) or not basis.strip():
            raise OutputValidationError("Invalid timing provenance.")
    stage("decide_and_describe")
    moments, skipped, visuals = [], [], {}
    for obs in sorted(observations, key=lambda o:o["ms"]):
        response = provider.describe(deepcopy(obs))
        if not isinstance(response, dict):
            raise OutputValidationError("Provider narration decision must be an object.")
        result = deepcopy(response)
        if result.get("decision") == "skip":
            if not isinstance(result.get("reason"), str) or not result["reason"].strip():
                raise OutputValidationError("Skipped observations require an explanation.")
            skipped.append({"id":obs["id"],"reason":result["reason"]})
            continue
        if result.get("decision") != "on_demand" or not isinstance(result.get("description"), str) or not result["description"].strip():
            raise OutputValidationError("Unsupported narration decision.")
        ms = obs["ms"]
        attach(result, visuals, "source_observation_id", obs["id"])
        moments.append({**result,"id":obs["id"],"observed_ms":ms,
                        "observation_id":obs["id"],"category":"graph" if "visual_id" in result else "text",
                        "timing_basis":obs.get("timing_basis","publisher_chapter"),
                        "schedule":{"start_ms":ms,"policy":"pause_video",
                                    "gap_end_ms":None,"estimated_speech_ms":None}})
    return {"video_id":key,"duration_ms":None,"moments":moments,"skipped":skipped,
            "visuals":list(visuals.values()),
            "notice":"" if moments else "No prepared analysis for this link."}


def document(data, provider, stage):
    """Assemble native prepared pages from independently owned provider block data."""
    stage("extract_native_text")
    raw = extract_pdf(data)
    stage("inspect_figures_and_scans")
    pages, visuals = [], {}
    for page in raw:
        n = page["page"]
        blocks = []
        if page["text"]:
            blocks.append({"id":f"p{n}_text","kind":"text","text":page["text"]})
        inspected = provider.inspect_page(data, deepcopy(page))
        if not isinstance(inspected, list):
            raise OutputValidationError("Provider page inspection must return a block list.")
        for candidate in inspected:
            if not isinstance(candidate, dict) or not isinstance(candidate.get("id"), str) or not candidate["id"].strip():
                raise OutputValidationError("Provider block requires a stable ID.")
            block = deepcopy(candidate)
            attach(block, visuals, "source_block_id", block["id"])
            blocks.append(block)
        if not blocks:
            blocks.append({"id":f"p{n}_ocr","kind":"unreadable",
                           "text":"No extractable text. This page needs OCR."})
        pages.append({"page":n,"blocks":blocks})
    return {"page_count":len(pages),"pages":pages,"visuals":list(visuals.values()),
            "notice":"" if visuals else "Native text only. OCR and AI figure descriptions are unavailable."}


def items(lesson):
    if lesson["source_type"] == "youtube":
        return lesson["moments"]
    return [b for p in lesson["pages"] for b in p["blocks"]]


def run(uid, kind, source, provider, stage):
    if kind == "pdf":
        payload = document(source,provider,stage)
    elif kind == "youtube":
        payload = timeline(source,provider,stage)
    else:
        raise ValueError("Unsupported source.")
    stage("validate_lesson")
    lesson = dict(schema_version=PREPARED_SCHEMA_VERSION, analysis_version=PREPARED_ANALYSIS_VERSION, language="en",
                  mode=provider.mode, lesson_id=uid, source_type=kind, **payload)
    validate_prepared_lesson(lesson)
    return lesson
