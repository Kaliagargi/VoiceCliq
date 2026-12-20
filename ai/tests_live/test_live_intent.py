"""REAL-INFERENCE tests for Phase 3. Billable. Skipped unless DRISHTIAI_LIVE=1.

Run:  DRISHTIAI_LIVE=1 python -m unittest tests_live.test_live_intent -v
Requires GEMINI_API_KEY (environment or ignored .env) and DRISHTIAI_INTENT_MODEL.

Unseen graph (not the bundled worksheet): f(x) = 3(x+1)^2+4 drawn dotted, g(x) = -2(x+1)^2+4 drawn solid.
Focus is on f with cursor x = 1. Expected values below were computed by hand, independently of the engine:
f(1)=16, g(1)=-4; f(-2)=7, g(-2)=2; f(0)=7, g(0)=2; f(2.5)=40.75; f(-3)=16; f(1.5)=22.75, g(1.5)=-8.5.
Observed results are written to docs/evidence/phase3_live_intent.json.
"""

import json
import os
import sys
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))

from pipeline.adapters.credentials import read_env_file  # noqa: E402
from pipeline.adapters.gemini_intent import GeminiIntentProvider  # noqa: E402
from pipeline.config import PipelineConfig  # noqa: E402
from pipeline.contracts import Focus, PdfLocation, RequestContext  # noqa: E402
from pipeline.graph.store import SQLiteGraphStore  # noqa: E402
from pipeline.reasoning.engine import ReasoningEngine  # noqa: E402
from test_reasoning_engine import build_unseen_graph  # noqa: E402

_ENV = {**read_env_file(), **os.environ}
LIVE = _ENV.get("DRISHTIAI_LIVE") == "1"

# (session, question, expected status, substrings that must appear in the answer)
CASES = (
    ("s1", "How far above the solid curve is this one?", "answered", ("20",)),
    ("s1", "and at negative two?", "answered", ("5",)),
    ("s2", "What's the difference between the solid one and this one at x = 0?", "answered", ("5", "lower")),
    ("s3", "What is the value of the dotted curve at 2.5?", "answered", ("40.75",)),
    ("s4", "Where is the lowest point of this curve?", "answered", ("4",)),
    ("s5", "Compare it with the other one", "answered", ("20",)),
    ("s6", "What is this one at x equals minus three?", "answered", ("16",)),
    ("s7", "is the solid one higher or lower than this at one point five", "answered", ("31.25", "lower")),
    ("s8", "How much higher is it than the dashed one?", "not_answered", ()),
    ("s9", "Who wrote this worksheet?", "not_answered", ()),
)


@unittest.skipUnless(LIVE, "Set DRISHTIAI_LIVE=1 to run billable real-model tests.")
class LiveIntentTests(unittest.TestCase):
    def test_unseen_questions_through_checked_reasoning(self):
        config = PipelineConfig(mode="live", intent_model=_ENV.get("DRISHTIAI_INTENT_MODEL") or None)
        intent = GeminiIntentProvider.from_config(config, max_calls=len(CASES) + 5)
        store = SQLiteGraphStore()
        self.addCleanup(store.close)
        ctx = RequestContext("owner", "build", ("lesson",), "en", "request")
        ref = build_unseen_graph(store, ctx, first_a=3, second_a=-2, first_style="dotted", second_style="solid")
        engine = ReasoningEngine(store, intent, config)
        records, failures = [], []
        for index, (session, question, expected, needles) in enumerate(CASES):
            focus = Focus("lesson", ref.scope.revision, "f_block", PdfLocation(1, "f_block"), 0, "f_visual", 1)
            started = time.monotonic()
            turn_ctx = RequestContext("owner", session, ("lesson",), "en", f"request-{index}")
            answer = engine.ask_detailed(focus, question, session, f"t{index}", turn_ctx)
            ok = (answer.status == "answered" and all(n in answer.answer for n in needles)) if expected == "answered" \
                else answer.status != "answered"
            call = intent.calls[-1]
            records.append({"question": question, "expected": expected, "required": list(needles), "status": answer.status,
                            "answer": answer.answer, "clarification": answer.clarification,
                            "citations": sorted({c.evidence_id for c in answer.citations}), "pass": ok,
                            "model_candidates": list(intent.last_candidates),
                            "turn_ms": int((time.monotonic() - started) * 1000), "model_ms": call.latency_ms,
                            "input_tokens": call.input_tokens, "output_tokens": call.output_tokens})
            if not ok:
                failures.append(question)
        out = Path(_ENV.get("DRISHTIAI_EVIDENCE_OUT") or ROOT / "docs" / "evidence" / "phase3_live_intent.json")
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps({"model": intent.model, "thinking": intent.thinking_level or "model default", "cases": records,
                                   "passed": len(CASES) - len(failures), "total": len(CASES)}, indent=2), encoding="utf-8")
        self.assertEqual(failures, [], f"Live intent failures recorded in {out}")


if __name__ == "__main__":
    unittest.main()
