# Phase 04 — Voice interaction pipeline

## A. Executive summary

Phase 4 connects bounded streaming speech to Phase 3's checked reasoning path. It implements the agreed PCM transport, optional energy-based endpoint detection, validated provider partials and finals, mathematical ambiguity handling, session identity, cancellation and idempotent terminal results. Optional synthesis generates audio through an injected adapter and keeps speech-ready text available when synthesis is unavailable.

The complete suite passed 171 tests, including 22 dedicated voice tests and one additional reasoning-memory regression. Tests used deterministic local components, synthetic reviewed live graph evidence and controlled ASR/TTS adapters. External speech and neural providers remain unverified. All implementation commits are local on `pipeline` under Kaliagargi.

## B. Architecture

```mermaid
flowchart TD
    APP[Application microphone permission, M and Escape] --> OPEN[Pipeline.open_turn]
    OPEN --> PREP[Authorised frozen Focus and glossary]
    PREP --> AUDIO[Sequenced bounded PCM and endpoint detector]
    AUDIO --> Q[Bounded async PCM queue]
    Q --> ASR[Injected streaming SpeechRecognitionPort]
    ASR --> VALID[Validate segment IDs, timestamps and payloads]
    VALID --> PARTIAL[Partial display events]
    VALID --> ASSEMBLE[Assemble finals and preserve alternatives]
    ASSEMBLE --> NORM[Math speech interpretation]
    NORM -->|Ambiguity| CLARIFY[Typed clarification]
    NORM -->|Clear| ASK[Pipeline.ask_detailed]
    ASK --> CHECK[Scoped graph, symbolic plan and verified citations]
    CHECK --> ANSWER[Terminal typed Answer]
    CLARIFY --> ANSWER
    ANSWER --> SPEECH[Grounded spoken text and optional TTS]
    APP --> CANCEL[Cancel token and reasoning lease]
    CANCEL --> Q
    CANCEL --> ASK
```

```mermaid
stateDiagram-v2
    [*] --> Listening: authorised open
    Listening --> Finalising: finish or endpoint
    Listening --> Terminal: cancel, capture timeout, no speech or invalid input
    Finalising --> Reasoning: final transcript only
    Finalising --> Terminal: clarification, empty speech, failure or cancel
    Reasoning --> Terminal: answer, failure or cancel
    Terminal --> Terminal: replay prior terminal batch
    Terminal --> [*]: cache expiry or close
```

The application owns microphone capture, permission, keyboard listeners, resampling and playback. It matches each notification to the active session, turn and selection epoch, and deduplicates event sequences. Voice session execution uses the same live Pipeline instance and event loop until disconnect.

## C. Repository structure

| File | Responsibility |
|---|---|
| pipeline/voice/contracts.py, errors.py | Immutable transport and event records, bounded data validation, typed voice errors |
| pipeline/voice/audio.py | Sequence and byte validation, optional local RMS endpoint |
| pipeline/voice/asr.py | Adapter validation, assembly, arithmetic and entity ambiguity |
| pipeline/voice/session.py | Async turn state, queue, finalization, cancel, replay and cleanup |
| pipeline/voice/speech.py | Speech rendering and bounded optional synthesis |
| pipeline/ports.py, pipeline/__init__.py | Voice reasoning port and normal live Pipeline entry points |
| pipeline/reasoning/engine.py, memory.py | Graph focus authorization, pre-dispatch cancellation and prior-memory restoration |
| tests/test_voice_*.py | Transport, ASR, speech, async lifecycle and integrated reasoning regressions |

## D. Function implementation catalogue

Local algorithms and contract validators are IMPLEMENTED. Functions that cross an injected provider or exercise a full live-mode boundary are MOCK_TESTED. The [function registry](../FUNCTION_REGISTRY.md) records function-level dependencies, tests, status and commits.

### `pipeline.voice.audio` · e10ad6d

| Function | Purpose, input and output | Test coverage | Status |
|---|---|---|---|
| `FrameState.__post_init__` | sequence/bytes/short flag → validated cursor | test_voice_audio | IMPLEMENTED |
| `validate_frame` | spec/sequence/PCM/state/policy → FrameDecision | test_voice_audio | IMPLEMENTED |
| `SpeechState.__post_init__` | sample counters → validated detector state | test_voice_audio | IMPLEMENTED |
| `detect_speech` | PCM/spec/state/policy → SpeechDetection | test_voice_audio | IMPLEMENTED |

### `pipeline.voice.contracts` · e10ad6d

| Function | Purpose, input and output | Test coverage | Status |
|---|---|---|---|
| `VoicePolicy.__post_init__` | capture/endpoint limits → validated policy | test_voice_audio, test_voice_asr, test_voice_session, test_voice_speech | IMPLEMENTED |
| `TurnHandle.__post_init__` | session/turn/epoch/deadline/spec → validated handle | test_voice_audio, test_voice_asr, test_voice_session, test_voice_speech | IMPLEMENTED |
| `VoiceSession.__post_init__` | handle/context/focus/policy → validated scoped session | test_voice_audio, test_voice_asr, test_voice_session, test_voice_speech | IMPLEMENTED |
| `TranscriptAlternative.__post_init__` | text/confidence → validated alternative | test_voice_audio, test_voice_asr, test_voice_session, test_voice_speech | IMPLEMENTED |
| `UncertainSpan.__post_init__` | offsets/choices → validated span | test_voice_audio, test_voice_asr, test_voice_session, test_voice_speech | IMPLEMENTED |
| `TranscriptSegment.__post_init__` | ID/times/text/final/alternatives → validated segment | test_voice_audio, test_voice_asr, test_voice_session, test_voice_speech | IMPLEMENTED |
| `Transcript.__post_init__` | final segments/text/spans → validated transcript | test_voice_audio, test_voice_asr, test_voice_session, test_voice_speech | IMPLEMENTED |
| `MathSpeechResult.__post_init__` | text/clarification → validated normalization | test_voice_audio, test_voice_asr, test_voice_session, test_voice_speech | IMPLEMENTED |
| `VoiceEvent.__post_init__` | identity/sequence/payload → validated event | test_voice_audio, test_voice_asr, test_voice_session, test_voice_speech | IMPLEMENTED |
| `SpeechOutput.__post_init__` | text/audio/fallback → validated output | test_voice_audio, test_voice_asr, test_voice_session, test_voice_speech | IMPLEMENTED |

### `pipeline.voice.asr` · 56af3b0

| Function | Purpose, input and output | Test coverage | Status |
|---|---|---|---|
| `decode_segment` | provider dict/time budget → validated segment | test_voice_asr, test_voice_session | IMPLEMENTED |
| `TranscriptAssembler.__init__` | event/segment/character limits → assembler | test_voice_asr, test_voice_session | IMPLEMENTED |
| `TranscriptAssembler._size` | segment → retained character count | test_voice_asr, test_voice_session | IMPLEMENTED |
| `TranscriptAssembler.add` | segment → accepted flag; deduplicate result ID | test_voice_asr, test_voice_session | IMPLEMENTED |
| `TranscriptAssembler.final` | buffer → ordered final transcript | test_voice_asr, test_voice_session | IMPLEMENTED |
| `TranscriptAssembler.clear` | buffer → released intermediate state | test_voice_asr, test_voice_session | IMPLEMENTED |
| `assemble_final` | segments → final transcript | test_voice_asr, test_voice_session | IMPLEMENTED |
| `_math_signature` | text/glossary → numeric, operator and alias signature | test_voice_asr, test_voice_session | IMPLEMENTED |
| `normalise_math_speech` | transcript/glossary → MathSpeechResult with clarification | test_voice_asr, test_voice_session | IMPLEMENTED |

### `pipeline.voice.asr` · 56af3b0

| Function | Purpose, input and output | Test coverage | Status |
|---|---|---|---|
| `transcribe_stream` | async PCM/spec/glossary/context/config/port → typed segments | test_voice_asr, test_voice_session | MOCK_TESTED |

### `pipeline.voice.speech` · 4336875

| Function | Purpose, input and output | Test coverage | Status |
|---|---|---|---|
| `SpeechPreferences.__post_init__` | derivation flag → validated preferences | test_voice_speech | IMPLEMENTED |
| `render_spoken` | Answer/preferences → optional speech-ready text | test_voice_speech | IMPLEMENTED |

### `pipeline.voice.speech` · 4336875

| Function | Purpose, input and output | Test coverage | Status |
|---|---|---|---|
| `synthesise` | text/voice/context/config/port → SpeechOutput | test_voice_speech, test_voice_session | MOCK_TESTED |

### `pipeline.voice.session` · cd06f6d

| Function | Purpose, input and output | Test coverage | Status |
|---|---|---|---|
| `create_session` | context/focus/spec/policy → VoiceSession | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager.__init__` | context/config/speech/reasoner/ask → bounded manager | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager._prune` | completed turns → bounded replay cache | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager._runtime` | turn ID → owned runtime | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager._emit` | runtime/kind/payload → numbered event | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager._drain` | runtime → pending events | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager.open_turn` | focus/spec/session/policy → TurnHandle | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager._frames` | runtime queue → PCM async iterator | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager._consume` | runtime → validated partial/final assembly | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager._deadline` | runtime → cancellation at wall deadline | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager._start_finish` | runtime → closed input and finalization task | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager.push_audio` | turn/sequence/PCM → ready events | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager.poll_events` | turn ID → pending events | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager.finish_turn` | turn ID → terminal batch | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager._terminal` | runtime/status/payload → one terminal batch | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager._ask_final` | runtime/final text → checked Answer | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager._finalise` | runtime → transcript and terminal event | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager.cancel_turn` | turn ID/reason → terminal event | test_voice_session | MOCK_TESTED |
| `VoiceSessionManager.aclose` | manager → cancelled, cleared session | test_voice_session | MOCK_TESTED |

### `pipeline` · cd06f6d

| Function | Purpose, input and output | Test coverage | Status |
|---|---|---|---|
| `Pipeline._voice_manager` | live dependencies → session manager | test_voice_session | MOCK_TESTED |
| `Pipeline.open_turn` | focus/spec/session/policy → handle | test_voice_session | MOCK_TESTED |
| `Pipeline.push_audio` | turn/seq/PCM → ready events | test_voice_session | MOCK_TESTED |
| `Pipeline.poll_turn_events` | turn ID → pending events | test_voice_session | MOCK_TESTED |
| `Pipeline.finish_turn` | turn ID → immutable terminal batch | test_voice_session | MOCK_TESTED |
| `Pipeline.cancel_turn` | turn/reason → terminal event | test_voice_session | MOCK_TESTED |
| `Pipeline.close_voice` | session manager → released resources | test_voice_session | MOCK_TESTED |
| `Pipeline.synthesise_answer` | Answer/voice/preferences → optional SpeechOutput | test_voice_session | MOCK_TESTED |

### `pipeline.reasoning.engine` · 91e4945

| Function | Purpose, input and output | Test coverage | Status |
|---|---|---|---|
| `ReasoningEngine._snapshot_for_focus` | focus/context → authorised graph snapshot | test_reasoning_engine, test_voice_session | IMPLEMENTED |
| `ReasoningEngine.prepare_focus` | focus/context → bounded glossary | test_reasoning_engine, test_voice_session | IMPLEMENTED |
| `ReasoningEngine.cancel_turn` | context/session/turn/optional focus → cancellation flag | test_reasoning_engine, test_voice_session | IMPLEMENTED |

### `pipeline.reasoning.memory` · 91e4945

| Function | Purpose, input and output | Test coverage | Status |
|---|---|---|---|
| `TurnStateStore._reserve_turn_capacity` | turn cache → space for new entry | test_reasoning_memory, test_voice_session | IMPLEMENTED |
| `TurnStateStore.begin_turn` | ctx/focus/turn/text → lease or cached terminal | test_reasoning_memory, test_voice_session | IMPLEMENTED |
| `TurnStateStore.commit_turn` | lease/answer/bound → committed Answer | test_reasoning_memory, test_voice_session | IMPLEMENTED |
| `TurnStateStore.cancel_turn` | context/turn/optional focus → cancel or restore prior state | test_reasoning_memory, test_voice_session | IMPLEMENTED |

### `pipeline.ports` · cd06f6d

| Function | Purpose, input and output | Test coverage | Status |
|---|---|---|---|
| `VoiceReasoningPort.prepare_focus` | focus/context → ASR glossary | test_voice_session | MOCK_TESTED |
| `VoiceReasoningPort.cancel_turn` | context/session/turn/focus → bool | test_voice_session | MOCK_TESTED |

The audio gate is O(1) in sequence bookkeeping and O(samples) for optional energy measurement. Sequence gaps and malformed PCM fail the turn; duplicate sequence numbers do not change the queue or counters. ASR validates the closed segment schema and actual audio duration for each segment. Assembly retains a bounded dictionary keyed by provider result ID and sorts final segments by timestamp. Conflicting final updates and overlaps are errors. Math interpretation compares explicit numeric, operator and glossary signatures of alternative utterances and produces a short clarification if they differ. It preserves the final learner wording for Phase 3 reasoning.

VoiceSessionManager synchronizes transitions with an async lock. Final reasoning runs outside the event loop using the existing checked facade. The manager invalidates its cross-thread token first on cancellation. TurnStateStore reserves a cancellation tombstone even before dispatch and restores prior successful meaning if cancellation beats delivery and no later turn has consumed the state. Provider errors are logged by exception type; PCM and transcript content are absent from logs.

Speech rendering uses the checked Answer's spoken text and optionally its verified derivation. Synthesis accepts a bounded asynchronous bytes stream, handles provider errors and deadlines and supplies text fallback. It leaves playback and clip encoding selection to the adapter/application.

## E. Input/output contracts

The following Python calls use the public facade. `ai` must be the authorised live Pipeline with speech, graph evidence and cancellable reasoning ports.

```python
from pipeline.contracts import AudioSpec
from pipeline.voice.contracts import VoicePolicy

handle = await ai.open_turn(focus, AudioSpec(), "session", VoicePolicy())
await ai.push_audio(handle.turn_id, 0, pcm_frame)  # 3,200 bytes
events = await ai.finish_turn(handle.turn_id)
```

A validated ASR provider segment has this schema (the actual local test uses this wording and interval):

```json
{
  "result_id": "a",
  "start_ms": 0,
  "end_ms": 50,
  "text": "How much higher is this one than the solid one?",
  "is_final": true
}
```

Optional fields are `alternatives` (text and optional confidence) and `uncertain_spans` (start, end and optional alternatives). Final transcript includes ordered typed segments and relocated uncertainty offsets. Example cancel notification, with generated turn ID represented by a sample token:

```json
{
  "session_id": "session",
  "turn_id": "sample-turn",
  "sequence": 2,
  "selection_epoch": 7,
  "kind": "cancelled",
  "segment": null,
  "transcript": null,
  "answer": null,
  "reason": "escape"
}
```

Every notification has the same identity fields. A successful finish returns an ordered final_transcript event and answer event. A failed, cancelled or no_speech turn returns one terminal status. A repeat finish returns the original batch with the same sequence numbers. The optional TTS output contains text, optional binary audio and an optional fallback reason.

## F. Execution walkthrough

The integrated test constructs a synthetic reviewed graph with f(x) = 7(x+1)²+4 (dashed) and g(x) = 2(x+1)²+4 (solid). It freezes the selected f curve and cursor x=1 at selection epoch 7.

1. Open the turn with the authorised session. The graph snapshot validates the focus and supplies reviewed alias glossary hints.
2. Push a 100 ms test frame. The mock provider yields an interim transcript, which appears only as a partial display event. The reasoner has not been called.
3. Send a duplicate sequence 0; no extra PCM is accepted. Finish closes the source queue.
4. The mock provider finalizes "How much higher is this one than the solid one?" The final transcript contains that single final segment.
5. The final question enters Pipeline.ask_detailed once. The checked plan evaluates f(1)=32 and g(1)=12, verifies the 20-unit difference and cites both accepted source equations and visual bindings.
6. The final batch contains the transcript and the answered event with "20 units higher" and speech-ready text "Twenty units higher". Repeating finish yields an equal batch with unchanged sequence IDs.
7. A later voice turn asks "And at zero?" using the same session. The successful earlier bindings resolve the operands and the checked answer is five units higher.
8. With no synthesis adapter the speech output contains text and fallback_reason client_speech.

The cancellation tests separately interrupt ASR finalization and block the intent adapter during reasoning. After cancellation the terminal result stays cancelled and late responses cannot publish answers or change verified memory.

## G. Algorithms and engineering decisions

- The initial transport is mono 16 kHz signed little-endian PCM, 100 ms frames, 3,200 bytes per full frame, with a short even-byte final frame permitted.
- Manual endpoint is default. Optional RMS threshold 400 is a simple sample-energy heuristic, with 6 s no-speech and 1.5 s trailing silence defaults. Sample and wall-clock bounds limit recording to 30 s.
- Confidence is retained as evidence of provider uncertainty. The speech layer does not adopt a universal numerical confidence cutoff.
- The final question length is bounded to 2,000 characters; assembly limits are 1,024 events, 128 segments and 32,000 retained characters.
- One recording is active per VoiceSessionManager. The default replay cache holds at most 32 completed turns for five minutes. Pending partial events are coalesced. Cancellation reserves reasoning state and drops late events.
- Source citations are cross-checked by the existing Phase 3 public boundary. Optional TTS receives grounded speech, and generation has a 4 MiB byte cap plus provider timeout.

## H. Test report

| Suite | Cases | Result |
|---|---:|---|
| test_voice_audio | 4 | Passed |
| test_voice_asr | 6 | Passed |
| test_voice_speech | 3 | Passed |
| test_voice_session | 9 | Passed |
| Additional cancellation reservation memory regression | 1 | Passed |
| Existing Phase 3 suite | 148 | Passed |
| Total | 171 | Passed |

The full suite completed in 6.188 seconds. Focused voice tests completed in 5.762 seconds on local Python 3.13, including deliberate timeout and wall-clock capture tests. The invalid-provider-timing case produces the expected voice_asr_failed diagnostic and does not invoke reasoning. Real ASR/TTS accuracy, device interaction and cloud provider cancellation have not been tested.

## I. Performance report

| Metric | Result |
|---|---|
| Full regression time | 6.188 s observed |
| Focused voice tests time | 5.762 s observed |
| Full PCM frame | 3,200 bytes (derived from agreed format) |
| Maximum accepted PCM | 960,000 bytes / 300 full frames, plus one queue sentinel |
| Transcript and synthesis budgets | 32,000 retained characters; 4 MiB generated audio |
| External model/API calls | 0 in the controlled validation |
| Tokens and billed inference cost | No external inference invoked; live cost and tokens unmeasured |
| Process peak memory, real ASR/TTS latency, time to first partial | Unmeasured |

Real provider connection latency, recognition accuracy under noise, cancellation latency beyond cooperative adapters, and the intent provider are future integration and evaluation bottlenecks.

## J. Git report

Branch `pipeline`. All phase commits were created under `Kaliagargi <183256171+Kaliagargi@users.noreply.github.com>`.

| Commit | Message | Files / functions |
|---|---|---|
| e10ad6d | feat(voice): define transport contracts and bounded PCM endpoint detection | voice contracts/errors/audio/init, audio tests |
| 56af3b0 | feat(voice): validate streaming transcripts and clarify mathematical alternatives | voice/asr.py and ASR tests |
| 4336875 | feat(voice): render speech-ready answers and optional bounded synthesis | voice/speech.py and synthesis tests |
| 91e4945 | feat(voice): prepare authorised focus and reserve reasoning cancellation safely | reasoning engine/memory and reasoning tests |
| cd06f6d | feat(voice): wire scoped asynchronous voice turns into the checked pipeline | Pipeline facade, voice port and session manager, lifecycle tests |

The Phase 4 documentation checkpoint follows these code commits and is identifiable by the message `docs(phase-04): document voice lifecycle and local verification`. No push was executed. Read-only remote verification observed `8e95fa3e753538683b19662c767a105a5c9e6105` on origin/pipeline, unchanged from the earlier phase checkpoint.

## K. Limitations and technical debt

The streaming ASR and TTS interfaces require concrete provider adapters and real input recordings for quality, timing and cancellation evaluation. The energy-based endpoint is an optional heuristic and has not been calibrated on real microphone input. The voice manager is session-local and in-memory; restart clears replay and transient state. A caller must reuse the same manager, handle event ordering and epoch mismatches, and stop playback on Escape or a changed selection. If an injected synchronous reasoner or noncooperative adapter cannot stop promptly, cancellation invalidates its result; underlying provider work may continue until cleanup or the provider's own deadline. The real PDF and YouTube source integrations remain future phases.

## L. Run it yourself

```powershell
python -m unittest discover -s tests -p 'test_voice_*.py' -v
python -m unittest discover -s tests -p 'test_reasoning_*.py' -v
python -m unittest discover -s tests -v
git status -sb
git log -6 --format='%h %an %s'
```

See the [integration guide](../INTEGRATION_GUIDE.md#phase-4-asynchronous-voice-integration) for public methods and application event handling.

## M. Next phase readiness

The local Phase 4 exit checks for audio transport, mocked streaming, question grounding, cancellation and text fallback passed. Phase 5 PDF processing is ready to begin when authorised. It will populate reviewed source evidence for the existing graph and reasoning boundaries. No Phase 5 work was started in this checkpoint.
