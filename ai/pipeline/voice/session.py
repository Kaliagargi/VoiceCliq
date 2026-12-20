"""Asynchronous streaming voice lifecycle, without microphone or playback control."""

import asyncio
import logging
import re
from collections import deque
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from threading import Event
from time import monotonic, time
from uuid import uuid4

from ..config import PipelineConfig
from ..contracts import Answer, AudioSpec, Focus, RequestContext, require_text, require_text_tuple
from ..errors import AccessDeniedError, InputValidationError, OutputValidationError, PipelineError, ProviderTimeoutError
from ..ports import SpeechRecognitionPort, VoiceReasoningPort
from ..reasoning.memory import cancelled_answer
from .asr import TranscriptAssembler, normalise_math_speech, transcribe_stream
from .audio import FrameState, SpeechState, detect_speech, validate_frame
from .contracts import EventKind, Transcript, TranscriptSegment, TurnHandle, VoiceEvent, VoicePolicy, VoiceSession
from .errors import AudioFrameError, VoiceTurnError

logger = logging.getLogger("pipeline.voice")


def create_session(context: RequestContext, focus: Focus, spec: AudioSpec, policy: VoicePolicy,
                   clock: Callable[[], float] = time) -> VoiceSession:
    """Create a unique voice handle for a scoped focus after caller graph authorization."""
    if not isinstance(context, RequestContext) or not isinstance(focus, Focus) or not isinstance(spec, AudioSpec) or not isinstance(policy, VoicePolicy):
        raise InputValidationError("Voice start requires a typed context, focus, audio format and policy.")
    context.require_lesson(focus.lesson_id, context.owner_scope)
    handle = TurnHandle(context.session_id, uuid4().hex, focus.selection_epoch, clock() + policy.max_audio_seconds, spec)
    return VoiceSession(handle, context, focus, policy)


@dataclass(slots=True)
class _Runtime:
    session: VoiceSession
    glossary: tuple[str, ...]
    queue: asyncio.Queue[bytes | None]
    terminal: asyncio.Future[tuple[VoiceEvent, ...]]
    assembler: TranscriptAssembler = field(default_factory=TranscriptAssembler)
    frame_state: FrameState = field(default_factory=FrameState)
    speech_state: SpeechState = field(default_factory=SpeechState)
    invalidated: Event = field(default_factory=Event)
    pending: deque[VoiceEvent] = field(default_factory=deque)
    next_event: int = 0
    final_event: VoiceEvent | None = None
    state: str = "listening"
    asr_task: asyncio.Task | None = None
    finish_task: asyncio.Task | None = None
    deadline_task: asyncio.Task | None = None
    finished_at: float = 0


class VoiceSessionManager:
    """Own one active recording per caller session, with final-only checked reasoning."""

    def __init__(self, context: RequestContext, config: PipelineConfig, speech: SpeechRecognitionPort,
                 reasoner: VoiceReasoningPort, ask_question: Callable[[Focus, str, str, str], Answer], *,
                 max_cached_turns: int = 32) -> None:
        if not isinstance(context, RequestContext) or not isinstance(config, PipelineConfig):
            raise InputValidationError("Voice requires authorised context and configuration.")
        if not callable(getattr(speech, "transcribe_stream", None)):
            raise InputValidationError("Voice requires a streaming speech adapter.")
        if not callable(getattr(reasoner, "prepare_focus", None)) or not callable(getattr(reasoner, "cancel_turn", None)) or not callable(ask_question):
            raise InputValidationError("Voice requires focus authorization, checked reasoning and cancellation interfaces.")
        if type(max_cached_turns) is not int or max_cached_turns <= 0:
            raise InputValidationError("Voice replay cache limit must be positive.")
        self.context = context
        self.config = config
        self.speech = speech
        self.reasoner = reasoner
        self.ask_question = ask_question
        self.max_cached_turns = max_cached_turns
        self._turns: dict[str, _Runtime] = {}
        self._active: str | None = None
        self._lock = asyncio.Lock()
        self._closed = False

    def _prune(self) -> None:
        """Bound retained terminal results; drop transient source and transcript data after expiry."""
        now = monotonic()
        for turn_id, runtime in list(self._turns.items()):
            if runtime.terminal.done() and now - runtime.finished_at > 300:
                del self._turns[turn_id]
        completed = sorted((runtime.finished_at, turn_id) for turn_id, runtime in self._turns.items() if runtime.terminal.done())
        while len(completed) >= self.max_cached_turns:
            _, turn_id = completed.pop(0)
            del self._turns[turn_id]

    def _runtime(self, turn_id: str) -> _Runtime:
        """Find a turn owned by this manager's authorised session."""
        require_text(turn_id, "turn_id")
        runtime = self._turns.get(turn_id)
        if runtime is None:
            raise VoiceTurnError("Voice turn is unavailable in this session.")
        return runtime

    def _emit(self, runtime: _Runtime, kind: EventKind, *, segment: TranscriptSegment | None = None,
              transcript: Transcript | None = None, answer: Answer | None = None, reason: str | None = None) -> VoiceEvent:
        """Assign a monotonically numbered event and coalesce undelivered partials under a cap."""
        handle = runtime.session.handle
        event = VoiceEvent(handle.session_id, handle.turn_id, runtime.next_event, handle.selection_epoch,
                           kind, segment, transcript, answer, reason)
        runtime.next_event += 1
        if kind == "partial_transcript":
            runtime.pending = deque(item for item in runtime.pending if item.segment is None or item.segment.result_id != segment.result_id)
            if len(runtime.pending) >= 64:
                for item in runtime.pending:
                    if item.kind == "partial_transcript":
                        runtime.pending.remove(item)
                        break
        runtime.pending.append(event)
        return event

    @staticmethod
    def _drain(runtime: _Runtime) -> tuple[VoiceEvent, ...]:
        """Return pending events in generation order exactly once from the drain queue."""
        result = tuple(runtime.pending)
        runtime.pending.clear()
        return result

    async def open_turn(self, focus: Focus, audio_spec: AudioSpec, session_id: str,
                        policy: VoicePolicy | None = None) -> TurnHandle:
        """Authorise the frozen item and start a single streaming ASR turn after caller capture permission."""
        if session_id != self.context.session_id:
            raise AccessDeniedError("Recording session does not match the authorised caller.")
        if policy is None:
            policy = VoicePolicy(max_audio_seconds=min(30, self.config.max_audio_seconds),
                                 provider_timeout_seconds=self.config.provider_timeout_seconds)
        if not isinstance(policy, VoicePolicy) or policy.max_audio_seconds > self.config.max_audio_seconds or policy.provider_timeout_seconds > self.config.provider_timeout_seconds:
            raise InputValidationError("Voice policy exceeds configured capture or provider limits.")
        if not isinstance(focus, Focus) or not isinstance(audio_spec, AudioSpec):
            raise InputValidationError("Recording requires a typed focus and agreed PCM format.")
        self.context.require_lesson(focus.lesson_id, self.context.owner_scope)
        async with self._lock:
            if self._closed or self._active is not None:
                raise VoiceTurnError("Voice is closed or a recording is already active.")
        try:
            glossary = await asyncio.wait_for(asyncio.to_thread(self.reasoner.prepare_focus, focus, self.context), policy.provider_timeout_seconds)
        except TimeoutError as exc:
            raise ProviderTimeoutError("Voice focus authorization timed out.") from exc
        require_text_tuple(glossary, "speech glossary", unique=False)
        if len(glossary) > 128 or sum(map(len, glossary)) > 4096:
            raise OutputValidationError("Reasoning glossary exceeds the speech boundary.")
        async with self._lock:
            if self._closed or self._active is not None:
                raise VoiceTurnError("Voice is closed or a recording is already active.")
            self._prune()
            session = create_session(self.context, focus, audio_spec, policy)
            runtime = _Runtime(session, glossary, asyncio.Queue(maxsize=policy.max_audio_seconds * 10 + 1), asyncio.get_running_loop().create_future())
            turn_id = session.handle.turn_id
            self._turns[turn_id] = runtime
            self._active = turn_id
            runtime.asr_task = asyncio.create_task(self._consume(runtime))
            runtime.deadline_task = asyncio.create_task(self._deadline(runtime))
            return session.handle

    async def _frames(self, runtime: _Runtime) -> AsyncIterator[bytes]:
        """Supply queued PCM to ASR until end-of-stream or token invalidation."""
        while not runtime.invalidated.is_set():
            data = await runtime.queue.get()
            if data is None or runtime.invalidated.is_set():
                return
            yield data

    async def _consume(self, runtime: _Runtime) -> None:
        """Collect provider partial/final segments without ever dispatching interim text to reasoning."""
        session = runtime.session
        try:
            async for segment in transcribe_stream(self._frames(runtime), session.handle.audio_spec, runtime.glossary,
                                                   session.context, self.config, self.speech, session.policy.max_audio_seconds * 1000):
                async with self._lock:
                    if runtime.terminal.done():
                        return
                    rate = session.handle.audio_spec.sample_rate_hz * 2 * session.handle.audio_spec.channels
                    captured_ms = (runtime.frame_state.total_bytes * 1000 + rate - 1) // rate
                    if segment.end_ms > captured_ms:
                        raise OutputValidationError("Transcript segment extends beyond accepted audio.")
                    if runtime.assembler.add(segment) and not segment.is_final:
                        self._emit(runtime, "partial_transcript", segment=segment)
            async with self._lock:
                if runtime.state == "listening":
                    self._terminal(runtime, "failed", reason="speech_stream_ended_early")
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("voice_asr_failed", extra={"failure_type": type(exc).__name__})
            async with self._lock:
                if not runtime.terminal.done():
                    reason = "speech_provider_timeout" if isinstance(exc, ProviderTimeoutError) else "speech_provider_failed"
                    self._terminal(runtime, "failed", reason=reason)

    async def _deadline(self, runtime: _Runtime) -> None:
        """Cancel a started recording that reaches its wall-clock capture deadline."""
        await asyncio.sleep(runtime.session.policy.max_audio_seconds)
        async with self._lock:
            if runtime.state == "listening":
                self._terminal(runtime, "cancelled", reason="recording_timeout")

    def _start_finish(self, runtime: _Runtime) -> None:
        """Close the audio stream exactly once and launch finalization without blocking capture callbacks."""
        if runtime.state != "listening":
            return
        runtime.state = "finalising"
        runtime.queue.put_nowait(None)
        if runtime.deadline_task is not None:
            runtime.deadline_task.cancel()
        runtime.finish_task = asyncio.create_task(self._finalise(runtime))

    async def push_audio(self, turn_id: str, sequence: int, pcm: bytes) -> tuple[VoiceEvent, ...]:
        """Accept one sequential PCM frame, returning any ready partial or endpoint events."""
        async with self._lock:
            runtime = self._runtime(turn_id)
            if runtime.terminal.done() or runtime.state != "listening":
                return ()
            session = runtime.session
            try:
                decision = validate_frame(session.handle.audio_spec, sequence, pcm, runtime.frame_state, session.policy)
            except AudioFrameError:
                self._terminal(runtime, "failed", reason="audio_transport_error")
                raise
            if decision.accepted:
                runtime.frame_state = decision.state
                detection = detect_speech(pcm, session.handle.audio_spec, runtime.speech_state, session.policy)
                runtime.speech_state = detection.state
                runtime.queue.put_nowait(pcm)
                if detection.event == "speech_started":
                    self._emit(runtime, "speech_started")
                elif detection.event == "no_speech":
                    self._terminal(runtime, "no_speech", reason=detection.reason)
                elif detection.event == "end":
                    self._emit(runtime, "endpoint", reason=detection.reason)
                    self._start_finish(runtime)
        await asyncio.sleep(0)
        async with self._lock:
            return self._drain(runtime)

    async def poll_events(self, turn_id: str) -> tuple[VoiceEvent, ...]:
        """Drain asynchronous transcript/status notifications while preserving the event sequence."""
        async with self._lock:
            return self._drain(self._runtime(turn_id))

    async def finish_turn(self, turn_id: str) -> tuple[VoiceEvent, ...]:
        """Finish recording once, returning the same final transcript and terminal event on retry."""
        async with self._lock:
            runtime = self._runtime(turn_id)
            if not runtime.terminal.done():
                self._start_finish(runtime)
        result = await asyncio.shield(runtime.terminal)
        async with self._lock:
            # Terminal results delivered here need not also remain in the polling queue.
            terminal_sequences = {event.sequence for event in result}
            runtime.pending = deque(item for item in runtime.pending if item.sequence not in terminal_sequences)
        return result

    def _terminal(self, runtime: _Runtime, kind: EventKind, *, reason: str | None = None,
                  transcript: Transcript | None = None, answer: Answer | None = None) -> tuple[VoiceEvent, ...]:
        """Invalidate the turn before cleanup and publish one terminal batch under the manager lock."""
        if runtime.terminal.done():
            return runtime.terminal.result()
        previous = runtime.state
        session = runtime.session
        runtime.state = "terminal"
        runtime.invalidated.set()
        if previous == "reasoning" and kind != "answer":
            try:
                self.reasoner.cancel_turn(session.context, session.handle.session_id, session.handle.turn_id, focus=session.focus)
            except Exception as exc:
                logger.error("voice_reasoning_cancellation_failed", extra={"failure_type": type(exc).__name__})
        if self._active == session.handle.turn_id:
            self._active = None
        for task in (runtime.asr_task, runtime.deadline_task):
            if task is not None and task is not asyncio.current_task() and not task.done():
                task.cancel()
        while not runtime.queue.empty():
            runtime.queue.get_nowait()
        runtime.queue.put_nowait(None)
        runtime.assembler.clear()
        pending_final = runtime.final_event if runtime.final_event in runtime.pending else None
        runtime.pending = deque(event for event in runtime.pending if
                                kind == "answer" and event.kind in ("speech_started", "endpoint"))
        events = []
        if transcript is not None:
            if runtime.final_event is None:
                runtime.final_event = self._emit(runtime, "final_transcript", transcript=transcript)
            elif pending_final is not None:
                runtime.pending.append(pending_final)
            events.append(runtime.final_event)
        else:
            runtime.final_event = None
        events.append(self._emit(runtime, kind, reason=reason, answer=answer))
        batch = tuple(events)
        runtime.finished_at = monotonic()
        runtime.terminal.set_result(batch)
        logger.info("voice_turn_terminal", extra={"voice_status": kind})
        return batch

    def _ask_final(self, runtime: _Runtime, text: str) -> Answer:
        """Dispatch final text only if the cross-thread voice token remains valid."""
        session = runtime.session
        if runtime.invalidated.is_set():
            return cancelled_answer(session.handle.turn_id, session.focus.revision)
        return self.ask_question(session.focus, text, session.handle.session_id, session.handle.turn_id)

    async def _finalise(self, runtime: _Runtime) -> None:
        """Wait for final ASR, clarify uncertain math or run one checked final question."""
        session = runtime.session
        try:
            await asyncio.wait_for(asyncio.shield(runtime.asr_task), session.policy.provider_timeout_seconds)
        except asyncio.CancelledError:
            async with self._lock:
                if not runtime.terminal.done():
                    self._terminal(runtime, "cancelled", reason="transcription_cancelled")
            return
        except TimeoutError:
            async with self._lock:
                if not runtime.terminal.done():
                    self._terminal(runtime, "failed", reason="speech_finalisation_timeout")
            return
        except Exception as exc:
            logger.warning("voice_finalisation_failed", extra={"failure_type": type(exc).__name__})
            async with self._lock:
                if not runtime.terminal.done():
                    self._terminal(runtime, "failed", reason="speech_finalisation_failed")
            return
        async with self._lock:
            if runtime.terminal.done():
                return
            try:
                transcript = runtime.assembler.final()
                if runtime.frame_state.total_bytes == 0 or not transcript.text.strip():
                    self._terminal(runtime, "no_speech", reason="no_final_speech")
                    return
                normalized = normalise_math_speech(transcript, runtime.glossary)
            except PipelineError as exc:
                logger.warning("voice_transcript_invalid", extra={"failure_type": type(exc).__name__})
                self._terminal(runtime, "failed", reason="invalid_final_transcript")
                return
            if normalized.clarification is not None:
                answer = Answer(session.handle.turn_id, "clarify", None, normalized.clarification, True, (), (),
                                session.focus.revision, normalized.clarification)
                self._terminal(runtime, "answer", transcript=transcript, answer=answer)
                return
            runtime.assembler.clear()
            runtime.pending = deque(event for event in runtime.pending if event.kind != "partial_transcript")
            runtime.final_event = self._emit(runtime, "final_transcript", transcript=transcript)
            runtime.state = "reasoning"
        try:
            result = await asyncio.wait_for(asyncio.to_thread(self._ask_final, runtime, normalized.text), session.policy.provider_timeout_seconds)
        except asyncio.CancelledError:
            async with self._lock:
                if not runtime.terminal.done():
                    self._terminal(runtime, "cancelled", reason="reasoning_cancelled")
            return
        except TimeoutError:
            async with self._lock:
                if not runtime.terminal.done():
                    self._terminal(runtime, "failed", reason="reasoning_timeout")
            return
        except Exception as exc:
            logger.warning("voice_reasoning_failed", extra={"failure_type": type(exc).__name__})
            async with self._lock:
                if not runtime.terminal.done():
                    self._terminal(runtime, "failed", reason="reasoning_failed")
            return
        async with self._lock:
            if runtime.terminal.done():
                return
            if not isinstance(result, Answer) or (result.turn_id, result.revision) != (session.handle.turn_id, session.focus.revision):
                self._terminal(runtime, "failed", reason="invalid_reasoning_result")
            elif result.status == "cancelled":
                self._terminal(runtime, "cancelled", reason="reasoning_cancelled")
            else:
                self._terminal(runtime, "answer", transcript=transcript, answer=result)

    async def cancel_turn(self, turn_id: str, reason: str) -> VoiceEvent:
        """Invalidate active voice work immediately, dropping interim and late provider events."""
        if not isinstance(reason, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,63}", reason):
            raise InputValidationError("Cancellation requires a machine-readable reason.")
        async with self._lock:
            return self._terminal(self._runtime(turn_id), "cancelled", reason=reason)[-1]

    async def aclose(self) -> None:
        """Cancel active work and release queued data when the application closes the voice manager."""
        async with self._lock:
            self._closed = True
            for runtime in self._turns.values():
                if not runtime.terminal.done():
                    self._terminal(runtime, "cancelled", reason="session_closed")
                for task in (runtime.finish_task, runtime.asr_task, runtime.deadline_task):
                    if task is not None and not task.done():
                        task.cancel()
            tasks = [task for runtime in self._turns.values() for task in (runtime.finish_task, runtime.asr_task, runtime.deadline_task) if task is not None]
            self._turns.clear()
        if tasks:
            await asyncio.wait(tasks, timeout=1)
