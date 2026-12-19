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

Future application integration will freeze the selected `Focus` before audio capture and use `open_turn`, `push_audio`, `finish_turn`, and `cancel_turn`. The UI owns M/escape handling, device permission, PCM conversion and playback. The Python side will validate sequences and handle final-only question dispatch, cancellation and late events. Typed questions will call `ask_detailed` with the same frozen focus. Events should carry session, turn, sequence and selection epoch. No voice functions are currently available. See [data contracts](DATA_CONTRACTS.md) for proposed records and [testing](TESTING.md) for executable smoke checks.
