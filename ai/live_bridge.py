"""Bind each lesson to its own graph, human review queue and provider cache."""
import os
from functools import lru_cache
from pathlib import Path
from threading import RLock
from uuid import uuid4
from weakref import finalize

from dotenv import load_dotenv
from fastapi import HTTPException
from pipeline import Pipeline
from pipeline.config import PipelineConfig
from pipeline.contracts import Focus, PdfLocation, RequestContext, VideoLocation, record_dict
from pipeline.graph.access import LiveGraphAccess
from pipeline.graph.store import SQLiteGraphStore
from pipeline.learning.engine import LearningEngine
from pipeline.live.pdf import LivePdfAnalysis
from pipeline.live.video_graph import LiveVideoAnalyzer
from pipeline.ports import LivePorts
from pipeline.reasoning.engine import ReasoningEngine
from pipeline.review.queue import FileReviewQueue

ROOT = Path(__file__).resolve().parent
for name in (".env", "env"):
    load_dotenv(ROOT.parent / name, override=False)

MODE = os.getenv("DRISHTIAI_MODE", "live")
LOCK = RLock()


def settings():
    values = dict(os.environ, DRISHTIAI_MODE="live")
    for kind in ("PDF", "VIDEO"):
        values.setdefault(f"DRISHTIAI_{kind}_MODEL", values.get("DRISHTIAI_INTENT_MODEL", ""))
    return PipelineConfig.from_env(values)


def directory(key):
    return Path(os.getenv("REVIEW_ROOT", ROOT / "review_data")) / key


@lru_cache(maxsize=16)
def runtime(key, session, version):
    from pipeline.adapters.gemini_intent import GeminiIntentProvider
    from pipeline.adapters.gemini_video import GeminiVideoObserver
    from pipeline.adapters.gemini_vision import GeminiPdfVision
    from pipeline.adapters.youtube_metadata import YouTubeDataMetadata

    cfg = settings()
    root = directory(key)
    review = FileReviewQueue(root)
    store = SQLiteGraphStore(root / "graph.sqlite")
    access = LiveGraphAccess(store)
    cache = root / "vision_cache"
    vision = GeminiPdfVision(cfg.pdf_model, cache_dir=cache)
    observer = GeminiVideoObserver(cfg.video_model, YouTubeDataMetadata(), cache_dir=cache)
    intent = GeminiIntentProvider.from_config(cfg)
    pdf = LivePdfAnalysis(store, ocr=vision, vision=vision, reviewer=review,
                          provider_version=vision.version, review_version=version)
    video = LiveVideoAnalyzer(store, observer, model_version=observer.version,
                              reviewer=review, review_version=version)
    ctx = RequestContext(key, session, (key,), "en", uuid4().hex)
    ports = LivePorts(pdf, video, retrieval=access, evidence=access, intent=intent,
                      reasoning=ReasoningEngine(store, intent, cfg), learning=LearningEngine(store, cfg))
    engine = Pipeline.live(cfg, ctx, ports)
    finalize(engine, store.close)
    return engine


def analyze(key, data, url):
    with LOCK:
        review = FileReviewQueue(directory(key))
        engine = runtime(key, key, review.version)
        return engine.pdf(data, lesson_id=key) if data is not None else engine.youtube(url, lesson_id=key)


def respond(lesson, body, actor):
    key = lesson["lesson_id"]
    session = actor + "-" + key
    engine = runtime(key, session, FileReviewQueue(directory(key)).version)
    if "pages" in lesson:
        choices = [(b, PdfLocation(p["page"], b["id"])) for p in lesson["pages"] for b in p["blocks"]]
    else:
        choices = [(m, VideoLocation(time_ms=body.ms)) for m in lesson["moments"]]
    selected = next(((item, loc) for item, loc in choices if item["id"] == body.item), None)
    if not selected:
        raise HTTPException(422, "Select a visible source first.")
    item, location = selected
    focus = Focus(key, lesson["revision"], body.item, location, body.epoch, item.get("visual_id"), body.cursor_x)
    if body.question is not None:
        answer = engine.ask_detailed(focus, body.question, session, uuid4().hex)
        return {"answer": answer.answer, "uncertain": answer.uncertain,
                "status": answer.status, "clarification": answer.clarification,
                "citations": [record_dict(c.location) for c in answer.citations]}
    if body.answer is None:
        task = engine.create_practice(focus, learner_choice=body.choice, seed=body.epoch)
        return {"prompt": task.prompt, "item_id": task.item_id, "version": task.version}
    if not body.practice_id or not body.version:
        raise HTTPException(422, "Create a practice question first.")
    result = engine.grade_attempt(body.practice_id, body.version, body.answer)
    hint = result.clarification or engine.explain_feedback(result.attempt_id).explanation
    return {"correct": result.status == "correct", "status": result.status, "hint": hint}
