# Testing

From the repository root in PowerShell:

```powershell
python -m unittest discover -s tests -v
python -m pipeline pdf examples/curves.pdf --verbose
python -m pipeline youtube 'https://youtu.be/OU3XJsNX6HI' --verbose
```

Phase 1 ran 67 tests successfully, including the original six exact regression tests. Native PDF parsing, configured limits, typed contracts, source/output validation, progress, and mock live dispatch were exercised. No external inference was exercised.

Focused Phase 1 commands:

```powershell
python -m unittest discover -s tests -p test_config.py -v
python -m unittest discover -s tests -p test_contracts.py -v
python -m unittest discover -s tests -p test_lesson_contracts.py -v
python -m unittest discover -s tests -p test_live_worker.py -v
python -m unittest discover -s tests -p test_pipeline_live.py -v
python -m compileall -q pipeline tests
```

| Planned test category | Coverage |
|---|---|
| Deterministic | Schema, round trips, negative validation, graph transactions, unit/domain checks, unseen coefficients, source scope and cancellation |
| Mock provider | Invalid responses, latency/failure, ASR partial/final events, OCR conflict, vision gaps, no fallback to Prepared |
| Live provider | Real environment credentials and provider availability; keep separately reported |
| Evaluation | Frozen unseen documents/video observations, answer/citation correctness, accessibility, latency, peak memory, costs and sample counts |

Existing tests live in `tests/test_pipeline.py`; Phase 1 adds targeted tests across the configuration, contract, worker and facade modules. See the [Phase 1 test report](implementation/phase_01_core_architecture.md#h-test-report) for per-module counts, commands, results and remaining coverage.
