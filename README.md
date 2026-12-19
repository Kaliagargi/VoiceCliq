# Drishti AI pipeline

Local branch `demo/ai-only`. Python 3.11+ with a command line and importable functions. No web UI, API server, accounts or cloud credentials. Only PDF processing requires pypdfium2.

## Run from the extracted folder

```bash
python -m pipeline youtube "https://youtu.be/OU3XJsNX6HI" --verbose
python -m pip install -r requirements.txt
python -m pipeline pdf examples/curves.pdf --out lesson.json
python -m unittest discover -s tests -v
```

The CLI prints UTF-8 JSON by default. Progress goes to stderr. Choose a new file for each --out run.

## Python interface

```python
from pipeline import Pipeline

ai = Pipeline(progress=print)
video = ai.youtube("https://youtu.be/OU3XJsNX6HI")
document = ai.pdf("examples/curves.pdf")  # also accepts bytes
print(ai.ask(video, "plot", "Where is the minimum?"))
print(ai.practice(document, "p1_curve_1"))
```

Pass an ID from moments or pages[].blocks. The internal practice result includes the private answer key. Unknown questions return uncertain=true. Missing practice returns None. Invalid selections raise ValueError.

## Replace the prepared model

Inject your own Provider with `Pipeline(provider=your_provider)`. See tests/test_pipeline.py for a minimal replacement. Keep pipeline/worker.py responsible for assembling the output. The JSON examples in contracts/runtime_*.json are regression targets excluding the random lesson_id. The other two JSON files supply prepared numeric parameters.

| Function in pipeline/providers.py | Demo behaviour | Live integration |
|---|---|---|
| observe | Recognise the DowMath ID and supply four chapter candidates | Analyse the canonical URL and return id, ms, timing_basis and visual and speech evidence |
| describe | Skip one example cue and describe three | Compare speech and visuals, return skip with reason or on_demand with description and evidence |
| inspect_page | Match the bundled practice sheet by bytes and supply two figure blocks | Render pages, OCR missing text and describe figures with unique block IDs |
| tutor | Match sample questions on a selected visual | Ground answers in the selected item or return None |
| practice | Return a fixed prompt and answer | Generate a supported prompt and answer pair |

The demo never downloads a video. Other valid YouTube IDs produce an empty timeline. Other PDFs get native text in extraction order. Scanned pages without text are flagged for OCR. Limits are 20 MiB, 20 pages and 50,000 characters per page. Use trusted local PDFs. The sample PDF is included. Regenerating it with examples/build.py separately requires ReportLab.

The worker attaches only verified visuals. Keep human review separate from model output before enabling live inference. The current renderer-independent contract carries graph coefficients, source references and narration hints. It does not play audio.
