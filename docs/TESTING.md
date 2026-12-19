# Testing

From the repository root in PowerShell:

```powershell
python -m unittest discover -s tests -v
python -m pipeline pdf examples/curves.pdf --verbose
python -m pipeline youtube 'https://youtu.be/OU3XJsNX6HI' --verbose
```

Phase 2 ran 112 tests successfully, including all 67 Phase 1 regressions. SQLite is exercised both in-memory and through temporary persisted databases, with no network or external model use.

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

Phase 2 focused commands:

```powershell
python -m unittest discover -s tests -p 'test_graph_*.py' -v
python -m unittest discover -s tests -p test_graph_fixture.py -v
python -m unittest discover -s tests -p test_graph_search.py -v
python -m unittest discover -s tests -p test_graph_publication.py -v
python -m unittest discover -s tests -p test_graph_access.py -v
```

Graph tests cover identity, source and context scope, typed relationships, accepted support, conflict quarantine, table units, invalid/cyclic structures, manifest/index integrity, stale and forged reports, transaction rollback, persistent reopening, active revision safety, deletion isolation, focus ambiguity, future video evidence and bounded retrieval. The graph access tests use synthetic live-mode graph records; real AI source providers have not been exercised. The [Phase 2 report](implementation/phase_02_knowledge_graph.md#h-test-report) gives all 45 new test counts.
