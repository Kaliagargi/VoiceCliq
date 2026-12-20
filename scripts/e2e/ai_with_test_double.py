"""Start the real AI service (ai/server.py) with a local Gemini TEST DOUBLE for end-to-end tests.

Only the network call to Gemini is replaced. Storage access, FFprobe, the pipeline's window planning,
alignment, review, gap classification, scheduling, contract validation and the HTTP API are all real.
Every description and tutor answer produced here starts with "[TEST DOUBLE]" so it can never be
mistaken for real model output. Never use this launcher in a deployment.

Usage (from the repository root):
    python scripts/e2e/ai_with_test_double.py --port 8000
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

AI_DIR = Path(__file__).resolve().parents[2] / "ai"
sys.path.insert(0, str(AI_DIR))

import uvicorn  # noqa: E402

import server  # noqa: E402
from video_service import api  # noqa: E402
from video_service.service import AnalysisService  # noqa: E402
from video_service.tutor import GeminiTutor  # noqa: E402
from video_service.uploaded_video import GeminiUploadedVideoObserver  # noqa: E402

# Matches scripts/e2e/make-test-video.sh: an equation slide from 2 s, a labelled graph from 12 s.
OBSERVATIONS = [
    {"start": "00:02", "end": "00:11", "track_id": "slide", "state_id": "equation_slide", "uncertain": False,
     "relevance": "relevant", "visible": ["[TEST DOUBLE] Title Velocity", "[TEST DOUBLE] Equation v = d / t"],
     "spoken": []},
    {"start": "00:12", "end": "00:23", "track_id": "graph_main", "state_id": "graph_line", "uncertain": False,
     "relevance": "relevant",
     "visible": ["[TEST DOUBLE] Axes labelled time (s) and distance (m)", "[TEST DOUBLE] A red line rises steeply"],
     "spoken": []},
]


class Files:
    def upload(self, file, config):
        return SimpleNamespace(name="files/test-double", uri="test-double://upload",
                               state=SimpleNamespace(name="ACTIVE"))

    def get(self, name):
        return self.upload(None, None)

    def delete(self, name):
        return None


class Models:
    def generate_content(self, model, contents, config):
        schema = json.dumps(config.get("response_json_schema", {}))
        if "observations" in schema:
            start = float(getattr(getattr(contents[0], "video_metadata", None), "start_offset", "0s").rstrip("s")) \
                if not isinstance(contents[0], dict) else float(contents[0]["video_metadata"]["start_offset"][:-1])
            items = [o for o in OBSERVATIONS if int(o["start"][3:]) >= start]
            return SimpleNamespace(text=json.dumps({"observations": items}), usage_metadata=None)
        evidence = json.loads(contents)["video_evidence"]
        refs = [e["ref"] for e in evidence if e["type"] == "description"][:1]
        return SimpleNamespace(text=json.dumps({
            "answer": "[TEST DOUBLE] The graph shows distance rising with time, so the object moves away.",
            "answered_from": "video" if refs else "insufficient", "refs": refs,
            "follow_up": ["[TEST DOUBLE] What is the slope?"]}))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    client = SimpleNamespace(files=Files(), models=Models())
    cache = Path(tempfile.mkdtemp(prefix="drishtiai-e2e-cache-"))
    api._state["analysis"] = AnalysisService(observer_factory=lambda: GeminiUploadedVideoObserver(
        "test-double", client=client, cache_dir=cache))
    api._state["analysis"].model = "test-double"
    api._state["tutor"] = GeminiTutor("test-double", client=client)
    print("AI service running with the Gemini TEST DOUBLE; outputs are marked [TEST DOUBLE].", flush=True)
    uvicorn.run(server.app, host="127.0.0.1", port=args.port, log_level="info")


if __name__ == "__main__":
    main()
