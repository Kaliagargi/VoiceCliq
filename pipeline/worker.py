"""Source-specific pipelines converge on one versioned lesson."""
from .sources import extract_pdf


def attach(record, visuals, source_field, source_id):
    visual = record.pop("visual", None)
    if visual is None:
        return
    if visual.get("review_status") != "verified":
        record["review_status"] = "unclear"
        return
    v = {k:value for k,value in visual.items() if not k.startswith("source_")}
    v[source_field] = source_id
    key = v["id"]
    record["visual_id"] = key
    visuals.setdefault(key, v)


def timeline(key, provider, stage):
    stage("observe_video")
    observations = provider.observe(key)
    stage("decide_and_describe")
    moments, skipped, visuals = [], [], {}
    for obs in sorted(observations, key=lambda o:o["ms"]):
        result = provider.describe(obs)
        if result["decision"] == "skip":
            skipped.append({"id":obs["id"],"reason":result["reason"]})
            continue
        if result["decision"] != "on_demand" or not result["description"].strip():
            raise ValueError("Unsupported narration decision.")
        ms = obs["ms"]
        if type(ms) is not int or ms < 0:
            raise ValueError("Invalid timestamp.")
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
    stage("extract_native_text")
    raw = extract_pdf(data)
    stage("inspect_figures_and_scans")
    pages, visuals = [], {}
    for page in raw:
        n = page["page"]
        blocks = []
        if page["text"]:
            blocks.append({"id":f"p{n}_text","kind":"text","text":page["text"]})
        for block in provider.inspect_page(data, page):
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
    lesson = dict(schema_version="2.0", analysis_version="pipeline-1", language="en",
                  mode=provider.mode, lesson_id=uid, source_type=kind, **payload)
    records = items(lesson)
    ids = {r["id"] for r in records}
    visuals = {v["id"] for v in lesson["visuals"]}
    if len(ids) != len(records) or any("visual_id" in r and r["visual_id"] not in visuals for r in records):
        raise ValueError("Inconsistent lesson references.")
    return lesson
