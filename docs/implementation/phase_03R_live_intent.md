# Phase 3R — Live neural intent (reopened)

Status: **LIVE_VERIFIED for curve operations** (VALUE_AT, COMPARE_AT, EXTREMUM, FOLLOW_UP, UNKNOWN). TABLE_LOOKUP, FOLLOW_EDGE, READ/DESCRIBE and EXPLAIN through the live model are **LIVE_INTEGRATED, not verified** (no live cases yet).

## 1. Objective

Replace the regex `RuleIntentProvider` as the only interpreter with a real language model that turns a learner question into `IntentCandidate` data, while the existing symbolic layer keeps sole control of binding, arithmetic, verification and citations (design §8).

## 2. Original design requirements (design §8, reopening brief Phase 3)

parse_intent returns constrained JSON (operation, mentions, parameters, unit, missing slots, original spans) with no direct answer; deictic references ("this one", "the other one"); explicit spoken x has priority over the cursor; follow-ups carry operands within the same revision; ambiguity produces one clarification; the model cannot invent numeric answers; verification with unseen equations, parameter values, reversed operands, ambiguous references and follow-ups.

## 3. Previous gaps

`IntentPort` had no model implementation. Only the regex grammar and canned mock candidates had been exercised (gap analysis `phase_R0_live_gap_analysis.md`).

## 4. Architecture change

```
question ─► GeminiIntentProvider.parse_intent ──► Gemini (JSON schema) ─► sanitise_candidates
                                                                            │
ReasoningEngine ◄─ decode_candidate (literal-span and x checks, unchanged) ◄─┘
   └─ resolve_entities / resolve_followup ─► compile/validate/execute plan ─► verify_answer ─► Answer
```

No change to plans, rules, grounding or verification. One resolver change (below).

## 5. Files

| File | Change |
|---|---|
| pipeline/adapters/__init__.py | New package for concrete adapters (lazy SDK imports) |
| pipeline/adapters/credentials.py | `read_env_file`, `require_secret`: explicit secret loading, never logged |
| pipeline/adapters/gemini_intent.py | `GeminiIntentProvider`, `build_request`, `sanitise_candidates`, `CallRecord` |
| pipeline/graph/search.py | Deictic set gains "it", "this line", "this function", "this graph" (live run 1 defect) |
| tests/test_gemini_intent.py | 7 provider-independent tests (fake client) |
| tests_live/test_live_intent.py | Billable live test, skipped unless `DRISHTIAI_LIVE=1` |
| Dockerfile.live, .dockerignore, scripts/list_gemini_models.py | Runner for a host with Gemini network access; `.env` excluded from the image |
| requirements-live.txt, .env.example | Pinned live dependencies; every setting documented |
| docs/design/DrishtiAI_Live_Pipeline.md | Original design added to the repository |

## 6. Function report

| Function | Requirement | Input → output | Mechanism | Validation and errors | Tests |
|---|---|---|---|---|---|
| `GeminiIntentProvider.__init__` / `from_config` | Startup validation (brief §6) | model ID, key → adapter | google-genai `Client` | Blank model → ConfigurationError; missing `GEMINI_API_KEY` → ConfigurationError; client without `generate_content` rejected | unit |
| `build_request` | Do not send unrelated learner data | question, glossary, TurnMemory → JSON string | Serialisation | Sends only question, visible labels, previous operation and x. No owner, session, node IDs, evidence or audio | unit |
| `GeminiIntentProvider.parse_intent` | design §8 parse_intent | text, glossary, memory → 1–4 candidate dicts | `models.generate_content`, `response_mime_type=application/json`, `response_json_schema`, temperature 0 | One retry on 429/5xx; 401/403 → ProviderError; timeout → TimeoutError (engine maps to ProviderTimeoutError); malformed JSON → OutputValidationError; per-process call budget | unit + live |
| `sanitise_candidates` | Closed schema | model JSON → dicts | Key allow-list, empty-value removal | Unknown operation / empty list → OutputValidationError. Semantic checks remain in `decode_candidate` (mention must occur in question; model x must equal the spoken x) | unit + live |
| `anchor_candidates` (modified) | Deictic binding | "it" etc. → focused node | Existing ranking | Unchanged otherwise; full regression passes | unit regression + live |

Preprocessing: the glossary is the existing bounded `build_glossary` output (≤128 labels, ≤4096 chars). Postprocessing: `decode_candidate` replaces any model x with the x literally present in the question, or rejects the candidate.

## 7. Model integrated

| Item | Value |
|---|---|
| Provider | Gemini API, google-genai 3.12.0 |
| Model ID | `gemini-3.8-flash` (from `scripts/list_gemini_models.py`, chosen by owner) |
| Input | JSON `{question, visible_labels[], previous_turn{operation,x}|null}` + system instruction |
| Output schema | `{candidates:[{operation, mentions[], x?, unit?, extremum?, predicate?, direction?, missing_slots[], spans[]}]}` (1–4) |
| Execution host | Docker Desktop on the owner's Windows machine (`Dockerfile.live`); the Claude sandboxes block the Gemini host |

## 8. Live walkthrough (run 2, case 3: reversed operands)

Question "What's the difference between the solid one and this one at x = 0?", focus dotted f, cursor x = 1.
Model returned `COMPARE_AT, mentions ["the solid one","this one"], x "0"`. decode_candidate confirmed both mentions occur and x = 0 is spoken (overrides cursor 1). Resolver: "the solid one" → g by reviewed style, "this one" → f. Plan: g(0) − f(0) = 2 − 7 = −5. Answer: "solid curve g is 5 units lower than dotted curve f at x = 0. g = 2, f = 7." Citations formula_f, formula_g, style_f, style_g.

## 9–11. Real inputs and observed outputs

Unseen synthetic graph: f(x) = 3(x+1)²+4 (dotted), g(x) = −2(x+1)²+4 (solid), focus f, cursor x = 1. Neither coefficients nor styles match the bundled worksheet. Expected values computed by hand before the run.

| # | Question | Model candidate (abridged) | Status | Observed answer | Expected | Pass |
|---|---|---|---|---|---|---|
| 1 | How far above the solid curve is this one? | COMPARE_AT [this one, the solid curve] | answered | f 20 higher at x=1 (16 vs −4) | 20 | ✓ |
| 2 | and at negative two? | FOLLOW_UP x=−2 | answered | 5 higher (7 vs 2) | 5 | ✓ |
| 3 | What's the difference between the solid one and this one at x = 0? | COMPARE_AT [the solid one, this one] x=0 | answered | g 5 lower (2 vs 7) | 5 lower | ✓ |
| 4 | What is the value of the dotted curve at 2.5? | VALUE_AT [the dotted curve] x=2.5 | answered | 40.75 | 40.75 | ✓ |
| 5 | Where is the lowest point of this curve? | EXTREMUM minimum [this curve] | answered | min 4 at x=−1 | 4 at −1 | ✓ |
| 6 | Compare it with the other one | COMPARE_AT [it, the other one] | answered | 20 higher at x=1 | 20 | ✓ (failed in run 1) |
| 7 | What is this one at x equals minus three? | VALUE_AT [this one] x=−3 | answered | 16 | 16 | ✓ |
| 8 | is the solid one higher or lower than this at one point five | COMPARE_AT [the solid one, this] x=1.5 | answered | g 31.25 lower (−8.5 vs 22.75) | 31.25 lower | ✓ |
| 9 | How much higher is it than the dashed one? (no dashed curve exists) | COMPARE_AT [it, the dashed one] | clarify | "Which other curve should I compare?" | not answered | ✓ |
| 10 | Who wrote this worksheet? | UNKNOWN, missing intent | insufficient | "I do not have a supported source-based operation…" | not answered | ✓ |

Run 1 (before the resolver fix): 9/10; case 6 clarified because "it" was not a deictic. Run 1 also showed case 9 passing for the wrong reason (lhs unresolved). Both runs are committed: `docs/evidence/phase3_live_intent_run1.json`, `docs/evidence/phase3_live_intent.json`.

## 12. Commands executed

```powershell
docker build -f Dockerfile.live -t drishti-live .
docker run --rm --env-file .env drishti-live python scripts/list_gemini_models.py
docker run --rm --env-file .env -e DRISHTIAI_LIVE=1 -v "${PWD}\docs\evidence:/app/docs/evidence" drishti-live python -m unittest tests_live.test_live_intent -v
```
```bash
python -m unittest discover -s tests      # Python 3.12.16, sandbox VM
```

## 13–15. Test results

| Suite | Result |
|---|---|
| Provider-independent (`tests/`) | 223 passed, 0 failed (includes 7 Gemini adapter tests with a fake client: MOCK, not inference evidence) |
| Live (`tests_live/test_live_intent.py`) run 1 | 9/10 |
| Live run 2 after fix | 10/10, 30.5 s wall time |

## 16. Performance (run 2, n = 10 calls)

| Metric | Observed |
|---|---|
| Model latency | min 2,366 ms, median 2,704 ms, max 4,559 ms |
| Tokens | 7,585 input, 2,105 output (output includes thinking tokens) |
| Approx. cost | about $0.01 for the run (token counts × published Flash-tier prices; verify against billing) |
| Non-model reasoning time | ≤ 12 ms per turn (turn_ms − model_ms) |

Run 1 median was higher (3,556 ms, max 9,139 ms) with identical settings: latency varies run to run. The design target (answer ≤ 5 s after end of speech, unmeasured until ASR is integrated) leaves about 2 s for ASR finalisation at the current median.

## 17. Known limitations

- n = 10 from one model and one synthetic graph family; not a statistical accuracy estimate (Phase 8).
- No live cases yet for TABLE_LOOKUP, FOLLOW_EDGE, READ/DESCRIBE, EXPLAIN, unit requests, or mis-heard numbers ("four"/"for").
- Typed questions only; spoken input is Phase 4.
- Thinking tokens dominate output; a lower thinking setting has not been tried.
- Live runs require a host outside the sandbox (Docker Desktop).

## 18. Unresolved blockers

None for the verified operations. Sandbox egress to `generativelanguage.googleapis.com` remains blocked; live runs depend on the owner's machine.

## 19. Commits

`9ab7ed1` gap analysis · `810a92c` design doc · `89706fb` config · `3ae81ba` Gemini intent provider · `aa47d2e` .env model settings · `998d3ac`, `df43717` Docker runner · `2ebf291` "it" deixis fix · `648a338` raw candidates in evidence · `750fe7d` run 1 evidence · this report and run 2 evidence.

## 20. Acceptance gate

| Requirement | Function | Implementation status | Real input tested | Actual output | Test evidence | Result |
|---|---|---|---|---|---|---|
| Real LLM receives question | parse_intent | LIVE_VERIFIED | 10 unseen questions | Candidates above | phase3_live_intent.json | Pass |
| Bounded graph context only | build_request | LIVE_VERIFIED | Glossary of unseen graph | Labels only, no IDs | unit test + request schema | Pass |
| "this one" / "it" / "the other one" | parse_intent + anchor_candidates | LIVE_VERIFIED | cases 1, 6, 7, 9 | Correct binding | cases 1, 6, 7, 9 | Pass |
| Parameters incl. negative, decimal, spoken words | parse_intent + decode_candidate | LIVE_VERIFIED | cases 2, 4, 7, 8 | −2, 2.5, −3, 1.5 | cases 2, 4, 7, 8 | Pass |
| Reversed operands | COMPARE_AT | LIVE_VERIFIED | cases 3, 8 | "lower" with correct sign | cases 3, 8 | Pass |
| Follow-up | FOLLOW_UP + resolve_followup | LIVE_VERIFIED | case 2 | Same operands, new x | case 2 | Pass |
| Ambiguity / unsupported → no answer | clarification path | LIVE_VERIFIED | cases 9, 10 | clarify, insufficient | cases 9, 10 | Pass |
| LLM does not produce the number | engine + decode_candidate | LIVE_VERIFIED | all cases | Numbers from symbolic trace only; invented x rejected (unit) | evidence + unit | Pass |
| Unseen equations | build_unseen_graph | LIVE_VERIFIED | a=3, a=−2, h=−1, k=4 | Exact values | evidence | Pass |
| Error handling | retry/auth/malformed/budget | MOCK_TESTED | — | — | unit tests | Pass (not live-provoked) |
| TABLE_LOOKUP, FOLLOW_EDGE, EXPLAIN, READ/DESCRIBE via LLM | parse_intent | LIVE_INTEGRATED | none | — | — | Pending |
| Mis-heard number clarification | parse_intent | LIVE_INTEGRATED | none | — | — | Pending (Phase 4) |
| Answer ≤ 5 s after speech | end to end | NOT MEASURED | — | model median 2.7 s | — | Pending (Phase 4) |

**Gate decision:** the mandatory Phase 3 criteria in the reopening brief (unseen questions, equations, parameters, reversed operands, ambiguous references, follow-ups) are met for curve operations. Phase 4 may proceed. Table, edge and explanation intents will be added to the next live run.
