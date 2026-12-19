"""REAL-INFERENCE Phase 5 runner: analyse unseen PDFs with Gemini OCR/vision behind human review.

  python scripts/live_pdf.py analyze [test_pdfs/*.pdf ...]

Billable (Gemini). Needs GEMINI_API_KEY and DRISHTIAI_PDF_MODEL (falls back to DRISHTIAI_INTENT_MODEL).
State lives in review_data/ (graph.sqlite, pending review items, decisions). Evidence goes to
docs/evidence/phase5_<pdf stem>.json. Workflow: analyze -> python -m pipeline.review list/approve/reject ->
analyze again (a new revision is built because the review decisions changed).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path
from unittest.mock import Mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from pipeline import Pipeline  # noqa: E402
from pipeline.adapters.credentials import read_env_file  # noqa: E402
from pipeline.adapters.gemini_vision import GeminiPdfVision  # noqa: E402
from pipeline.config import PipelineConfig  # noqa: E402
from pipeline.contracts import RequestContext  # noqa: E402
from pipeline.graph.access import LiveGraphAccess  # noqa: E402
from pipeline.graph.store import SQLiteGraphStore  # noqa: E402
from pipeline.live.pdf import LivePdfAnalysis  # noqa: E402
from pipeline.ports import LivePorts  # noqa: E402
from pipeline.review.queue import FileReviewQueue  # noqa: E402


def lesson_id(path: Path) -> str:
    return "pdf_" + re.sub(r"[^a-z0-9_]+", "_", path.stem.lower()).strip("_")


def analyze(paths: list[Path], review_root: Path) -> int:
    env = {**read_env_file(), **os.environ}
    model = env.get("DRISHTIAI_PDF_MODEL") or env.get("DRISHTIAI_INTENT_MODEL")
    config = PipelineConfig(mode="live", pdf_model=model or None)
    vision = GeminiPdfVision(model or "", max_calls=200, cache_dir=review_root / "vision_cache")
    review_root.mkdir(parents=True, exist_ok=True)
    store = SQLiteGraphStore(review_root / "graph.sqlite")
    failures = 0
    try:
        for path in paths:
            queue = FileReviewQueue(review_root)
            lid = lesson_id(path)
            stale = queue.clear_undecided(lid)  # items from an older analysis version would never match again
            ctx = RequestContext("owner", "pdf-runner", (lid,), "en", f"analyze-{lid}")
            access = LiveGraphAccess(store)
            calls_before = len(vision.calls)
            errors_before = len(vision.errors)
            skipped_before = vision.skipped_lines
            hits_before = vision.cache_hits
            pending_before = {item["key"] for item in queue.pending()}
            started = time.monotonic()
            retried_after_provider_failure = False
            lesson, error = None, None
            for retry_tag in ("", "retry-1", "retry-2", "retry-3"):  # deterministic, so a healthy rebuild is found again
                adapter = LivePdfAnalysis(store, ocr=vision, vision=vision, reviewer=queue, provider_version=vision.version,
                                          review_version=queue.version, retry_tag=retry_tag)
                ai = Pipeline.live(config, ctx, LivePorts(adapter, Mock(), retrieval=access, evidence=access))
                calls_at_attempt = len(vision.calls) + vision.cache_hits
                try:
                    lesson, error = ai.pdf(path, lesson_id=lid), None
                except Exception as exc:  # recorded, never hidden
                    lesson, error = None, f"{type(exc).__name__}: {exc}"
                    break
                reused = len(vision.calls) + vision.cache_hits == calls_at_attempt
                provider_failed = any("unavailable (" in w for w in lesson.get("warnings") or ())
                # Never keep serving a revision built while the provider was failing: rebuild once with a retry tag.
                if not (reused and provider_failed):
                    break
                retried_after_provider_failure = True
            if error:
                failures += 1
            elapsed = int((time.monotonic() - started) * 1000)
            calls = vision.calls[calls_before:]
            pending = queue.pending()
            record = {
                "pdf": path.name, "lesson_id": lid, "model": vision.model, "review_version": queue.version,
                "error": error, "elapsed_ms": elapsed, "provider_version": vision.version,
                "rebuilt_after_cached_provider_failure": retried_after_provider_failure,
                "model_calls": {"ocr": sum(c.kind == "ocr" for c in calls), "figure": sum(c.kind == "figure" for c in calls),
                                "failed": sum(not c.ok for c in calls),
                                "latency_ms": [c.latency_ms for c in calls],
                                "input_tokens": sum(c.input_tokens or 0 for c in calls),
                                "output_tokens": sum(c.output_tokens or 0 for c in calls),
                                "errors": sorted(set(vision.errors[errors_before:]))},
                "ocr_lines_skipped": vision.skipped_lines - skipped_before,
                "cache_hits": vision.cache_hits - hits_before,
                "review": {"stale_cleared": stale, "pending_total": len(pending),
                           "new_pending": len([i for i in pending if i["key"] not in pending_before and i["lesson_id"] == lid])},
            }
            if lesson is not None:
                record.update({"revision": lesson.get("revision"), "coverage": lesson.get("coverage"),
                               "warnings": lesson.get("warnings"),
                               "pages": [{"page": page.get("page"), "blocks": [
                                   {"id": b.get("id"), "kind": b.get("kind"), "text": (b.get("text") or "")[:400] or None,
                                    "description": (b.get("description") or "")[:400] or None,
                                    "visual": next((v.get("review_status") for v in lesson.get("visuals", []) if v.get("id") == b.get("visual_id")), None)}
                                   for b in page.get("blocks", [])]} for page in lesson.get("pages", [])]})
            out = ROOT / "docs" / "evidence" / f"phase5_{path.stem}.json"
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")
            print(f"{path.name}: {'ERROR ' + error if error else 'ok'} | {len(calls)} model calls | "
                  f"{record['review']['new_pending']} new items awaiting review | {elapsed} ms -> {out.relative_to(ROOT)}")
    finally:
        store.close()
    print("Review with: python -m pipeline.review list   (images are in review_data/pending/)")
    return 1 if failures else 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=("analyze",))
    parser.add_argument("pdfs", nargs="*")
    parser.add_argument("--review-root", default=str(ROOT / "review_data"))
    args = parser.parse_args(argv)
    paths = [Path(p) for p in args.pdfs] or sorted((ROOT / "test_pdfs").glob("*.pdf"))
    if not paths:
        parser.error("no PDFs given and test_pdfs/ is empty")
    return analyze(paths, Path(args.review_root))


if __name__ == "__main__":
    sys.exit(main())
