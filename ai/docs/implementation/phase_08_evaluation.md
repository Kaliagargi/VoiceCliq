# Phase 8 — Evaluation

Date 2026-12-20. All numbers below come from files in `docs/evidence/` produced by real runs (live Gemini on the owner's Docker Desktop; local Whisper; owner's PDFs, recordings and YouTube URLs). Nothing is estimated unless marked.

## 1. How to read these numbers

* **First run** = the first live run on data the code had never seen. This is the closest thing to a held-out score.
* **Final run** = after fixing the defects that run exposed, on the *same* data. These are development scores and overstate real accuracy. Every fix was general (parsing, resolution, wording) and is covered by offline tests, but there was no second unseen set to confirm it.
* Sample sizes are small (10–26 per component). A 95% interval on 10/10 still reaches down to about 70%.
* No separate held-out set was collected; the owner chose to wrap up once accuracy was clearly above 50%.

## 2. Accuracy

| Component | Data | First run (unseen) | Final run (dev) | Evidence |
|---|---|---|---|---|
| Typed questions → checked answer (Gemini intent + symbolic reasoning) | 10 unseen questions on an unseen graph | 9/10 (90%) | 10/10 | phase3_live_intent_run1.json, phase3_live_intent.json |
| Spoken questions end to end (Whisper → intent → answer) | 14 owner recordings, incl. noise, pause, silence, cancellation | 10/14 (71%) | 14/14 | phase4_live_voice_run1.json, phase4_live_voice.json |
| Speech recognition WER | 114 reference words | 6.1% | 6.1% (ASR unchanged) | phase4_live_voice.json |
| Spoken x values recovered exactly | 12 clips with an x | 10/12 | 12/12 | same |
| PDF questions (curves, equation, tables with blank/footnote, flowchart, off-topic) | 3 owner PDFs, 13 questions | 9/13 (69%) | 13/13 | phase5_live_questions*.json, phase 5R report |
| PDF table cells vs PDF text layer | 22 cells | — | 22/22 | test_reviewed_graph_regression |
| YouTube questions at reviewed moments, no future leakage | 3 videos, 26 questions | 23/26 reported, of which 3 were checker false positives: 26/26 real | 26/26 | phase6_live_questions*.json |
| Practice and grading on reviewed PDF graphs | 30 items, 61 gradings | — | 61/61 | phase7_reviewed_learning.json |

**Headline:** on first contact with unseen data the system got **51 of 63** live questions right (81%: intent 9/10, voice 10/14, PDF 9/13, video 23/26 as reported). Counting the three video checker false positives as correct, it is 54/63 (86%). Either way it is well above the owner's 50% bar. After general fixes the same sets pass 63/63.

## 3. What is not measured

| Gap | Why it matters |
|---|---|
| Video fact accuracy | 684 model-extracted video facts were bulk-approved without inspection. The 26/26 checks timing and leakage, not whether each fact is true. A 20-fact random spot check is the cheapest next step. |
| Handwritten PDF (priya.pdf) | 40 OCR lines extracted, none reviewed; not used in any answer. |
| Held-out accuracy after fixes | No second unseen set. |
| Semantic scorer, PDF/video pairing | Mock-tested only. |

## 4. Latency (voice, 14 clips, CPU int8 Whisper small, Docker Desktop)

Two live runs. The first fed each recording in one go; the second (owner's run, 2026-12-19 20:54 UTC, `DRISHTIAI_REALTIME=1`) fed audio at real speaking pace, as a microphone would, so partial transcripts can appear while the learner speaks. Both 14/14, WER 6.1%, x 12/12; intent re-run 10/10 alongside.

| Stage | Batch feed: median / max | Real-time feed: median / max |
|---|---|---|
| End of speech → answer | 6.4 s / 13.9 s (Phase 4R) | **5.0 s** / 9.1 s |
| Whisper final decode | 2.7 s / 11.7 s | 2.3 s / 6.6 s |
| Gemini intent call | 3.0 s / 4.5 s | 2.9 s / 6.6 s |
| Partial transcripts | none observed | 21 partials in 10 of 14 clips; first partial median 3.6 s after speech start |
| Whisper model load (once) | 3.1 s | 3.6 s |

Target was 5 s: **met at the median in real-time mode (5.03 s), not at the tail** (max 9.1 s).

### Latency A/B (owner's runs, 2026-12-19 ~20:55–20:58 UTC)

| Setting | Accuracy | Intent call median / max | End of speech → answer median / max | Evidence |
|---|---|---|---|---|
| Intent, thinking = model default | 10/10 | 3.1 s / 4.2 s | — | phase3_live_intent.json |
| Intent, thinking = `low` | **10/10** | **2.0 s / 3.0 s** | — | latency_intent_low.json |
| Intent, thinking = `minimal` | 2/10 | 0.3 s (every call rejected by the API, no tokens returned; the 2 "passes" are questions whose expected outcome was a refusal) | — | latency_intent_minimal.json |
| Voice, real-time, thinking `low` + final beam 1 | 13/14 | 2.4 s / 6.1 s | **4.7 s** / 19.8 s | latency_voice_fast.json |

Reading:
* `low` thinking keeps accuracy and saves about 1 s per question. **Recommended:** `DRISHTIAI_INTENT_THINKING=low`.
* `minimal` is not usable with this model: the provider refuses the request. (The evidence file records only the generic failure; the provider's message was not captured.)
* Beam 1 did not make the final decode faster (median 2.4 s vs 2.3 s at beam 5) and cost one clip: "the solid one" was heard as "the one solid one", so the system asked "Which curve should I compare first?" instead of answering. That is a safe failure, but beam 5 is better. **Keep `DRISHTIAI_ASR_BEAM` at its default (5).**
* The 19.8 s tail comes from one 13.7 s decode, and the model load took 11 s instead of 3–4 s, so the machine was likely busy during this run. Tail latency needs a quieter re-run before drawing conclusions.

Source processing: three PDFs 36–63 s each (first run, model calls); three videos 21–36 s per video for 5–6 two-minute windows. Cached re-runs make no model calls.

## 5. Cost (estimated from token counts; verify against Google billing)

| Item | Estimate |
|---|---|
| One intent run (10 questions) | about $0.01 |
| One voice run (14 clips; ASR local, free) | about $0.01 |
| Fresh analysis of the three PDFs | about 21k input + 28k output tokens |
| Analysis of the three videos (17 clip calls, ~200k tokens) | about $0.20–0.30 |
| All phases together | well under $1 against the $5 cap |

Caching (`review_data/vision_cache`, keyed by adapter version and crop/window) means repeat runs and regressions cost nothing.

## 6. Failure recovery observed live

* Gemini transient error → one retry, then a typed error; a PDF revision built during a provider failure is never reused (retry tags).
* Schema rejected by the API ("too many states") → fixed by removing length constraints; probe script catches it in one call.
* Model paraphrases a mention → re-quote round; still invented → OutputValidationError, no answer.
* Cache miss in the free regression → test fails instead of calling the model.
* Unreviewed facts never reach answers; blank and footnoted cells are refused or qualified.

## 7. Verdict

| Requirement | Status |
|---|---|
| Real metrics on unseen data | LIVE_VERIFIED (first-run numbers above, small samples) |
| Held-out confirmation after fixes | NOT_IMPLEMENTED (owner accepted) |
| Latency target 5 s | Met at the median in real-time mode (5.0 s); tail up to 9.1 s |
| Cost within budget | Met (estimate) |
