"""One Gemini vision call on the bundled worksheet figure: prints the result or the exact provider error.

  python scripts/probe_vision.py      (billable: one small request)
"""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from pipeline.adapters.credentials import read_env_file  # noqa: E402
from pipeline.adapters.gemini_vision import GeminiPdfVision  # noqa: E402
from pipeline.config import PipelineConfig  # noqa: E402
from pipeline.contracts import RequestContext  # noqa: E402
from pipeline.live.pdf import inspect_page, read_pdf, render_region  # noqa: E402
from pipeline.ports import SourceRequest  # noqa: E402

env = {**read_env_file(), **os.environ}
model = env.get("DRISHTIAI_PDF_MODEL") or env.get("DRISHTIAI_INTENT_MODEL") or ""
config = PipelineConfig(mode="live")
request = SourceRequest("probe", RequestContext("owner", "probe", ("probe",), "en", "probe"), config)
doc = read_pdf(ROOT / "examples" / "curves.pdf", config)
crop = render_region(doc, inspect_page(doc, 1, config), (0.0, 0.0, 1.0, 0.5))
vision = GeminiPdfVision(model, max_calls=3)
for kind, call in (("ocr", lambda: vision.extract(crop, request)), ("figure", lambda: vision.inspect(crop, "", (), request))):
    try:
        print(kind, "OK:", call())
    except Exception as exc:
        print(kind, "FAILED:", type(exc).__name__, exc)
print("provider errors:", vision.errors or "none")
