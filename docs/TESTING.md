# Testing

From the repository root in PowerShell:

```powershell
python -m unittest discover -s tests -v
python -m pipeline pdf examples/curves.pdf --verbose
python -m pipeline youtube 'https://youtu.be/OU3XJsNX6HI' --verbose
```

Phase 00 ran six existing deterministic tests successfully in 0.185 seconds. Native PDF parsing was exercised, along with prepared outputs, invalid source input, unsupported questions, and a local replacement Provider. No external inference was exercised.

| Planned test category | Coverage |
|---|---|
| Deterministic | Schema, round trips, negative validation, graph transactions, unit/domain checks, unseen coefficients, source scope and cancellation |
| Mock provider | Invalid responses, latency/failure, ASR partial/final events, OCR conflict, vision gaps, no fallback to Prepared |
| Live provider | Real environment credentials and provider availability; keep separately reported |
| Evaluation | Frozen unseen documents/video observations, answer/citation correctness, accessibility, latency, peak memory, costs and sample counts |

Existing tests live in `tests/test_pipeline.py`. Future phases add unit, integration, negative, edge, regression and end-to-end cases as applicable. Report exact commands, output, passes/failures/skips and live verification separately. See the [audit test report](implementation/phase_00_audit.md#h-test-report) for baseline outputs.
