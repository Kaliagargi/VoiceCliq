# Phase 4R — Live voice pipeline (reopened)

Status: **LIVE_VERIFIED for recorded speech end to end** (14/14 clips). Two open items: the latency target is **not met**, and streaming partial transcripts were **not observed** in the live run. Speech synthesis stays text-only by design (client speech).

## 1. Objective

Replace the controlled transcript stubs with real speech recognition and verify that actual recorded human speech flows through the public voice API, neural intent and checked reasoning to a grounded, speech-ready answer.

## 2. Original requirements (design §7, reopening brief Phase 4)

Audio validation, speech recognition, partial transcript handling, final assembly, mathematical speech normalisation, neural intent, symbolic reasoning, grounded answer, speech-ready output, optional synthesis. Test with recorded human speech: mathematical speech, negative numbers, decimals, background noise, natural pauses and cancellation. Answer within 5 s after end of speech (design §10, unmeasured target).

## 3. Previous gaps

`SpeechRecognitionPort` had no implementation. Tests fed generated `TranscriptEvent` objects only.

## 4. Responsibility split

| AI pipeline (this repo) | Application (teammate) |
|---|---|
| PCM frame validation, turn lifecycle, cancellation, ASR, final assembly, math normalisation, intent, reasoning, `spoken_text` | M-key and button handling, microphone permission and capture, resampling to 16 kHz mono s16le, 100 ms framing, playback/browser speech, screen-reader announcements |

The live test stands in for the application by decoding recorded files to the agreed `AudioSpec` frames. No device access happens in Python.

## 5. Files

| File | Change |
|---|---|
| pipeline/adapters/whisper_asr.py | `WhisperStreamingASR` (SpeechRecognitionPort), `build_prompt`, `DecodeRecord` |
| pipeline/evaluation/metrics.py | `normalise_words`, `number_words`, `word_error_rate` |
| pipeline/reasoning/intent.py | Mixed digit/word decimals; "equal to" clauses; digit-led phrases not truncated; recogniser commas; thousands separators no longer truncated |
| pipeline/adapters/gemini_intent.py | One verbatim re-quote request; prompt rules for disfluency, spoken decimal points and "how far above B is A" |
| tests/test_whisper_asr.py, tests/test_math_speech_forms.py, tests/test_gemini_intent.py | Provider-independent tests |
| tests_live/test_live_voice.py | Recorded speech through `open_turn` → `push_audio` → `finish_turn` / `cancel_turn` |
| test_audio/transcripts.txt | Reference transcripts (audio git-ignored) |
| requirements-live.txt | `av==16.1.0` pinned (19.x incompatible with faster-whisper 1.2.1) |

## 6. Function report

| Function | Requirement | Input → output | Mechanism | Validation / errors | Tests |
|---|---|---|---|---|---|
| `WhisperStreamingASR.__init__` / `from_config` | Startup validation | model size/path → loaded model | faster-whisper `WhisperModel`, CPU int8 | Missing model, missing package, object without `transcribe` → ConfigurationError | unit |
| `WhisperStreamingASR.transcribe_stream` | design §7 transcribe_stream | async PCM frames → partial and final segment dicts | Buffered audio; background partial decode (beam 1) every ≥ 2 s of new audio; one final decode (beam 5) at end of stream; Silero VAD filter; English; lesson glossary + maths vocabulary as initial prompt | Segment times clamped to audio duration; pending partial cancelled at stream end; buffer cleared in `finally`; output validated by existing `decode_segment` | unit + live |
| `build_prompt` | glossary biasing | glossary → bounded prompt | ≤ 32 labels + fixed maths words | Bounded length | unit |
| `word_error_rate` | Phase 8 metric | reference, hypothesis → WER, edits, words | Levenshtein over normalised words (digits spelled, minus = negative, "=" = equals, contractions expanded) | — | unit |
| `normalize_math_number` (modified) | normalise_math_speech | phrase → Decimal | Accepts digit tokens around "point" | Non-digit after "point" still rejected | unit |
| `extract_x` (modified) | explicit x priority | text → MathParameter | Adds "equal to"/"is equal to"; digit-led phrases continue; ", " treated as pause; ",<digit>" marks ambiguity | Ambiguity → clarification, never silent truncation | unit + live |
| `GeminiIntentProvider.parse_intent` (modified) | literal mentions | as Phase 3R | One corrective request when mentions are not verbatim; non-literal spans dropped | Literal rule in `decode_candidate` unchanged | unit + live |

No confidence threshold is used: Whisper word probabilities are uncalibrated (design §7 assemble_final).

## 7. Models integrated

| Role | Model | Version | Where it runs |
|---|---|---|---|
| ASR | Whisper `small` via faster-whisper | faster-whisper 1.2.1, CTranslate2 4.9.4, int8, CPU | Locally, in Docker Desktop on the owner's machine. Weights from Hugging Face, cached in the `drishti-models` volume. Audio never leaves the machine |
| Intent | `gemini-3.8-flash` | google-genai 3.12.0 | Gemini API. Receives transcript text only |

Model load time: 3.1 s (run 3), excluded from turn latency.

## 8. Execution walkthrough (clip 09, background noise)

Recorded m4a (10.4 s) → PyAV decode to 16 kHz mono → 104 frames of 3,200 bytes pushed with `push_audio` → `finish_turn` → final Whisper decode: "How far above the solid curve is **in** the dashed curve at x equals 1?" (one inserted word) → Gemini: COMPARE_AT [the dashed curve, the solid curve], x "1" → `decode_candidate` confirms x = 1 is spoken → resolver binds dashed → f, solid → g → f(1) − g(1) = 16 − (−4) = 20 → "dashed curve f is 20 units higher than solid curve g at x = 1."

## 9–11. Real inputs and observed outputs (run 3)

Speaker: project owner, one voice, Windows Sound Recorder (m4a). Unseen graph: f = 3(x+1)²+4 dashed, g = −2(x+1)²+4 solid, focus f, cursor x = 1. Expected values were computed by hand.

| Clip | Whisper final transcript | Result | WER |
|---|---|---|---|
| 01 compare | How much higher is this one than the solid one? | 20 higher ✓ | 0 |
| 02 follow-up (same session) | And at negative 2.5. | 11.25 higher ✓ | 0 |
| 03 minus | …at x equal to minus 3? | 16 ✓ | 0.167 |
| 04 minimum | Where is the minimum of the dashed curve? | 4 at x = −1 ✓ | 0 |
| 05 reversed | Is the one solid one higher or lower than this one at 0.75? | g 15.3125 lower ✓ | 0.067 |
| 06 other | Compare it, other one, add x equals 4. | 125 higher ✓ | 0.3 |
| 07 for/four | What is this one for x equals 2? | 31 ✓ | 0 |
| 08 point | What is the dashed curve at point 5? | 10.75 at x = 0.5 ✓ | 0 |
| 09 noise | …is in the dashed curve at x equals 1? | 20 higher ✓ | 0.071 |
| 10 long pause | What is the value of this curve at negative 1? | 4 ✓ | 0 |
| 11 casual | Um, so what's the vertex of this one? | vertex 4 at x = −1 ✓ | 0 |
| 12 off-topic | Who made this worksheet? | insufficient, no answer ✓ | 0 |
| 13 cancel (half the audio, then Escape) | — | cancelled, no answer ✓ | — |
| 14 silence | — | no_speech ✓ | — |

Corpus WER: **6.1%** (7 edits / 114 reference words, 12 clips). x value correctly recovered: **12/12**. Re-quote requests needed: 0 in run 3.

### Iteration history (same clips)

| Run | Voice | Cause of failures | General fix |
|---|---|---|---|
| 1 | 10/14 | "equal to" not parsed; "point 5" rejected; model paraphrased a misrecognised phrase; disfluent "one solid one" | Grammar for "equal to" and mixed decimals; digit-led phrases; verbatim re-quote; disfluency prompt rule |
| 2 | 11/14 | Recogniser commas inside a number; model read "point 5" as 5 (safely clarified); operand order unclear under noise | Pause commas; decimal-point and operand-order prompt rules. Also found: "1,000" was read as 1 (now clarified) and "2 point 75" was read as 2 (fixed in run 1) |
| 3 | 14/14 | — | — |

Because these 14 clips guided the fixes, they are **development data**. Phase 8 needs a fresh held-out recording set.

## 12. Commands

```powershell
docker build -f Dockerfile.live -t drishti-live .
docker run --rm --env-file .env -e DRISHTIAI_LIVE=1 -e DRISHTIAI_SPEECH_MODEL=small -v drishti-models:/root/.cache/huggingface -v "${PWD}\test_audio:/app/test_audio:ro" -v "${PWD}\docs\evidence:/app/docs/evidence" drishti-live python -m unittest tests_live.test_live_intent tests_live.test_live_voice -v
```

## 13–15. Test results

| Suite | Result |
|---|---|
| Provider-independent (`tests/`) | 234 passed (fake Whisper and fake Gemini clients are mocks, not inference evidence) |
| Live intent (Phase 3 regression after parser changes) | 10/10 |
| Live voice run 1 / 2 / 3 | 10/14, 11/14, 14/14 |

## 16. Performance (run 3, 12 answered or declined turns; cancel and silence excluded)

| Stage | Min | Median | Max |
|---|---|---|---|
| End of speech (`finish_turn`) → answer | 4,905 ms | 6,359 ms | 13,873 ms |
| Whisper final decode (CPU, Docker) | 2,539 ms | 2,755 ms | 11,702 ms |
| Gemini intent | 2,145 ms | 2,993 ms | 4,532 ms |
| Cancellation → cancelled event | 502 ms (includes a fixed 500 ms wait in the test) | | |

**The 5 s design target is not met** (median 6.4 s; 3 of 12 turns under 5 s, each at about 4.9 s). Clip 11 decoded in 11.7 s for a 5.1 s recording in both runs where it was measured; the cause is not yet diagnosed (a likely candidate is Whisper's temperature fallback on the filler word). Options to evaluate: Whisper `base` or `small.en`, beam 1 for the final pass, running Whisper on the RTX 2050 natively instead of CPU Docker, a lower Gemini thinking setting, overlapping ASR finalisation with capture. None has been measured.

Cost: Gemini only (ASR is local); about 12 calls per voice run, roughly a cent.

## 17. Known limitations

- One speaker, one microphone, 14 short clips used for development; WER is not a population estimate.
- **Partial transcripts: 0 observed.** The test pushes audio faster than real time, so no background partial decode finished before the stream ended. Partial display under real-time capture is untested.
- No uncertain-span or alternative output from Whisper, so "Did you say X or Y?" clarification is only reached through the reasoning layer's parse checks.
- English only. Model weights download from Hugging Face on first use (cached afterwards).
- TTS: none integrated. `spoken_text` is returned for browser speech, as the design specifies for the first release.

## 18. Blockers

None for functionality. The latency target is an open performance item, not a blocker for Phase 5.

## 19. Commits

`ef07a26` WER metric · `11a3338` Whisper adapter · `162d398` live voice test · `e470698` PyAV pin · `58a17a2` run 1 evidence · `20c58de` decimal and "equal to" parsing · `9a752e5` verbatim re-quote · `a623959` candidates in evidence · `1c4602a` run 2 evidence · `d239fdc` commas and thousands separators · `9ec9feb` prompt rules · this report with run 3 evidence.

## 20. Acceptance gate

| Requirement | Function | Status | Real input tested | Actual output | Evidence | Result |
|---|---|---|---|---|---|---|
| Audio validation | validate_frame | LIVE_VERIFIED | 14 recordings as PCM frames | Accepted, short final frame handled | phase4_live_voice.json | Pass |
| Speech recognition | WhisperStreamingASR | LIVE_VERIFIED | 12 spoken clips | WER 6.1% | evidence | Pass |
| Partial transcript handling | transcribe_stream partials | LIVE_INTEGRATED | — | 0 partials observed | evidence `partials` | **Open** |
| Final transcript assembly | TranscriptAssembler | LIVE_VERIFIED | all clips | Single final per turn | evidence | Pass |
| Maths speech normalisation | extract_x, normalize_math_number | LIVE_VERIFIED | minus, negative, decimals, "point 5", "equal to" | 12/12 x values | evidence + unit | Pass |
| Neural intent from speech | GeminiIntentProvider | LIVE_VERIFIED | 12 transcripts | Correct operations | evidence | Pass |
| Symbolic reasoning and grounded answer | ReasoningEngine | LIVE_VERIFIED | 11 answerable clips | Exact values, citations | evidence | Pass |
| Negative numbers, decimals | — | LIVE_VERIFIED | 02, 03, 05, 08, 10 | Correct | evidence | Pass |
| Background noise | — | LIVE_VERIFIED | 09 | Correct despite an inserted word | evidence | Pass |
| Natural pause | — | LIVE_VERIFIED | 10 (2–3 s pause) | Single correct question | evidence | Pass |
| Cancellation | cancel_turn | LIVE_VERIFIED | 13 | cancelled, no answer | evidence | Pass |
| No speech | VAD + session | LIVE_VERIFIED | 14 | no_speech | evidence | Pass |
| Follow-up by voice | resolve_followup | LIVE_VERIFIED | 01 → 02 | 11.25 | evidence | Pass |
| Speech-ready output | render_spoken | IMPLEMENTED_LOCAL | — | `spoken_text` returned | unit | Pass (text) |
| Speech synthesis (optional) | SpeechSynthesisPort | NOT_IMPLEMENTED (by design choice) | — | text fallback | — | Deferred |
| Answer ≤ 5 s after speech | end to end | MEASURED | 12 turns | median 6.4 s | evidence | **Fail** |

**Gate decision:** every functional requirement for recorded speech passes, including cancellation, noise and pauses. Phase 5 does not depend on the open items, so it may proceed. Phase 4 stays open for real-time partial verification and latency.
