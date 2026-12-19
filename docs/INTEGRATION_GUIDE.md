# Python integration guide

Current mode requires Python 3.11+ and the pinned `pypdfium2` dependency for PDF sources. No server, browser, credentials or cloud infrastructure is required for the prepared demo.

```python
from pipeline import Pipeline

worker = Pipeline(progress=print)
lesson = worker.pdf("examples/curves.pdf")
answer = worker.ask(lesson, "p1_curve_1", "vertex")
practice = worker.practice(lesson, "p1_curve_1")
assert answer["uncertain"] is False
```

Use IDs from `pages[].blocks` or `moments`. The public answer dictionary contains `answer`, `uncertain` and `citations`. An unknown item raises `ValueError`; unsupported questions return null answers and uncertainty. Practice results contain private rubrics and must be protected by the consuming application. The sample PDF and prepared video are the only sources with fixed visual inference. Other PDFs get native text where available and other valid YouTube IDs get empty timelines. CLI progress goes to stderr.

## Explicit live source integration

```python
from pipeline import Pipeline
from pipeline.config import PipelineConfig
from pipeline.contracts import RequestContext
from pipeline.ports import LivePorts

def make_live_pipeline(pdf_adapter, video_adapter, owner_scope, session_id, request_id):
    config = PipelineConfig(mode="live")
    context = RequestContext(owner_scope, session_id, (), "en", request_id)
    return Pipeline.live(config, context, LivePorts(pdf_adapter, video_adapter))
```

The application supplies authorised identity and concrete source adapters implementing `analyze_pdf(data, request, progress)` and `analyze_video(video_id, request, progress)`. Both return a typed `Lesson` with compatible scope and metadata and are checked before serialization. The adapter interfaces are ready, and their wiring has been mock-tested in `tests/test_pipeline_live.py`. Concrete real-analysis adapters are scheduled for Phases 5 and 6. Configuration can be loaded explicitly from `PipelineConfig.from_env()` with the `.env.example` key names. Preserve a lesson's returned revision and grant permission for the returned lesson ID in subsequent authorised contexts. Catch `PipelineError` subclasses for recoverable input/configuration/output/provider failures; filesystem access may raise `OSError`.

Future application integration will freeze the selected `Focus` before audio capture and use `open_turn`, `push_audio`, `finish_turn`, and `cancel_turn`. The UI owns M/Escape handling, device permission, PCM conversion and playback. The Python side will validate sequences and handle final-only question dispatch, cancellation and late events. `AudioSpec` currently validates 16 kHz mono signed PCM with 100 ms, 3200-byte frames. Typed questions will call `ask_detailed` with the same frozen focus. Events should carry session, turn, sequence and selection epoch. Voice operations and live reasoning/practice are pending their phases. See [data contracts](DATA_CONTRACTS.md) and [testing](TESTING.md) for actual Phase 1 records and executable checks.
