"""Bounded, short-lived session semantics and idempotent, cancellable turn state."""

from collections.abc import Callable
from dataclasses import dataclass
from threading import RLock
from time import time
from uuid import uuid4

from ..contracts import Answer, Focus, RequestContext, TurnMemory, record_dict, require_integer, require_text
from ..errors import InputValidationError
from ..graph.schema import stable_id
from .errors import ReasoningError
from .resolution import BoundIntent, same_topic


@dataclass(frozen=True, slots=True)
class TurnLease:
    owner_scope: str
    session_id: str
    turn_id: str
    token: str
    revision: str
    previous: BoundIntent | None
    memory: TurnMemory | None
    cached: Answer | None = None


@dataclass(slots=True)
class _Session:
    successful: BoundIntent | None = None
    memory: TurnMemory | None = None
    pending: BoundIntent | None = None
    pending_expires: float = 0
    active_turn: str | None = None
    last_terminal_turn: str | None = None


@dataclass(slots=True)
class _Turn:
    token: str
    fingerprint: str | None
    revision: str
    focus: Focus
    answer: Answer | None = None
    expires_at: float = 0
    previous_successful: BoundIntent | None = None
    previous_memory: TurnMemory | None = None
    previous_pending: BoundIntent | None = None
    previous_pending_expires: float = 0


def cancelled_answer(turn_id: str, revision: str) -> Answer:
    """Create an explicit terminal cancellation event with no claims or evidence."""
    return Answer(turn_id, "cancelled", None, None, True, (), (), revision)


class TurnStateStore:
    """Store only bounded in-memory session bindings and cached terminal outcomes."""

    def __init__(self, *, ttl_seconds: int = 300, max_turns: int = 512, clock: Callable[[], float] = time) -> None:
        require_integer(ttl_seconds, "memory TTL", 1)
        require_integer(max_turns, "turn cache limit", 1)
        if not callable(clock):
            raise InputValidationError("Turn memory requires a clock.")
        self.ttl_seconds = ttl_seconds
        self.max_turns = max_turns
        self.clock = clock
        self._lock = RLock()
        self._sessions: dict[tuple[str, str], _Session] = {}
        self._turns: dict[tuple[str, str, str], _Turn] = {}

    def _prune(self, now: float) -> None:
        """Discard expired terminal cache entries and session semantics under the state lock."""
        for key, turn in list(self._turns.items()):
            if turn.answer is not None and turn.expires_at <= now:
                del self._turns[key]
        for key, session in list(self._sessions.items()):
            if session.memory is not None and session.memory.expires_at <= now:
                session.memory = None
                session.successful = None
            if session.pending_expires <= now:
                session.pending = None
            if session.active_turn is None and session.memory is None and session.pending is None:
                del self._sessions[key]

    def _reserve_turn_capacity(self) -> None:
        """Evict the oldest completed entry when a new active or cancelled turn needs space."""
        if len(self._turns) >= self.max_turns:
            completed = [(turn.expires_at, item) for item, turn in self._turns.items() if turn.answer is not None]
            if not completed:
                raise ReasoningError("Turn state capacity is exhausted.")
            del self._turns[min(completed)[1]]

    def begin_turn(self, context: RequestContext, focus: Focus, turn_id: str, text: str) -> TurnLease:
        """Acquire one session turn or replay the identical unexpired terminal result."""
        require_text(turn_id, "turn_id")
        require_text(text, "question")
        if not isinstance(context, RequestContext) or not isinstance(focus, Focus):
            raise InputValidationError("Turn acquisition requires an authorised context and typed Focus.")
        context.require_lesson(focus.lesson_id, context.owner_scope)
        key = (context.owner_scope, context.session_id)
        turn_key = (*key, turn_id)
        fingerprint = stable_id(record_dict(focus), text)
        now = self.clock()
        with self._lock:
            self._prune(now)
            prior = self._turns.get(turn_key)
            if prior is not None:
                if prior.fingerprint is None and prior.answer is not None and prior.answer.status == "cancelled":
                    if prior.focus != focus:
                        raise InputValidationError("Pre-cancelled turn has a different frozen focus.")
                    return TurnLease(*key, turn_id, prior.token, prior.revision, None, None, prior.answer)
                if prior.fingerprint != fingerprint:
                    raise InputValidationError("Turn ID was already used for a different question or focus.")
                if prior.answer is None:
                    raise ReasoningError("This turn is in progress; retry after its terminal result.")
                return TurnLease(*key, turn_id, prior.token, prior.revision, None, None, prior.answer)
            existing = self._sessions.get(key)
            if existing is not None and existing.active_turn is not None:
                raise ReasoningError("Another turn is active in this session.")
            self._reserve_turn_capacity()
            # Active sessions are bounded by the turn cache; also cap dormant session semantics.
            if existing is None and len(self._sessions) >= self.max_turns:
                dormant = [(max(session.pending_expires, session.memory.expires_at if session.memory else 0), item)
                           for item, session in self._sessions.items() if session.active_turn is None]
                if not dormant:
                    raise ReasoningError("Session state capacity is exhausted.")
                del self._sessions[min(dormant)[1]]
            session = self._sessions.setdefault(key, _Session())
            previous = session.pending if session.pending and same_topic(session.pending.focus, focus) else session.successful
            if previous is not None and not same_topic(previous.focus, focus):
                previous = None
            memory = session.memory if session.successful and same_topic(session.successful.focus, focus) else None
            token = uuid4().hex
            self._turns[turn_key] = _Turn(token, fingerprint, focus.revision, focus,
                                        previous_successful=session.successful, previous_memory=session.memory,
                                        previous_pending=session.pending, previous_pending_expires=session.pending_expires)
            session.active_turn = turn_id
            return TurnLease(*key, turn_id, token, focus.revision, previous, memory)

    def commit_turn(self, lease: TurnLease, answer: Answer, bound: BoundIntent | None = None) -> Answer:
        """Commit a verified successful binding, or cache failure/clarification without replacing good memory."""
        if not isinstance(lease, TurnLease) or not isinstance(answer, Answer) or (answer.turn_id, answer.revision) != (lease.turn_id, lease.revision):
            raise InputValidationError("Terminal answer does not match its turn lease.")
        if answer.status == "answered" and (bound is None or not bound.ready or bound.focus.revision != lease.revision):
            raise InputValidationError("Verified answer requires its resolved scoped meaning.")
        key = (lease.owner_scope, lease.session_id)
        turn_key = (*key, lease.turn_id)
        now = self.clock()
        with self._lock:
            turn = self._turns.get(turn_key)
            if turn is None or turn.token != lease.token:
                return cancelled_answer(lease.turn_id, lease.revision)
            if turn.answer is not None:
                return turn.answer
            if bound is not None and bound.focus != turn.focus:
                raise InputValidationError("Turn meaning does not match its frozen focus.")
            session = self._sessions[key]
            if session.active_turn != lease.turn_id:
                return cancelled_answer(lease.turn_id, lease.revision)
            expires = now + self.ttl_seconds
            if answer.status == "answered":
                session.successful = bound
                session.memory = TurnMemory(lease.session_id, bound.focus.lesson_id, lease.revision, tuple(bound.entities),
                                            bound.operation, float(bound.x) if bound.x is not None else None, expires)
                session.pending = None
                session.pending_expires = 0
            elif answer.status == "clarify" and bound is not None and bound.issues and bound.operation not in ("UNKNOWN", "FOLLOW_UP"):
                session.pending = bound
                session.pending_expires = expires
            turn.answer = answer
            turn.expires_at = expires
            session.active_turn = None
            session.last_terminal_turn = lease.turn_id
            return answer

    def cancel_turn(self, context: RequestContext, turn_id: str, *, focus: Focus | None = None) -> bool:
        """Invalidate a running turn, or reserve cancellation before voice dispatch starts."""
        require_text(turn_id, "turn_id")
        if not isinstance(context, RequestContext):
            raise InputValidationError("Turn cancellation requires an authorised context.")
        if focus is not None:
            if not isinstance(focus, Focus):
                raise InputValidationError("Voice cancellation requires a typed frozen focus.")
            context.require_lesson(focus.lesson_id, context.owner_scope)
        key = (context.owner_scope, context.session_id)
        now = self.clock()
        with self._lock:
            self._prune(now)
            turn = self._turns.get((*key, turn_id))
            if turn is None:
                if focus is None:
                    return False
                self._reserve_turn_capacity()
                self._turns[(*key, turn_id)] = _Turn(uuid4().hex, None, focus.revision, focus,
                                                      cancelled_answer(turn_id, focus.revision), now + self.ttl_seconds)
                return True
            context.require_lesson(turn.focus.lesson_id, context.owner_scope)
            if focus is not None and focus != turn.focus:
                raise InputValidationError("Voice cancellation does not match the frozen reasoning focus.")
            session = self._sessions.get(key)
            if turn.answer is not None:
                # Voice may cancel after computation completed but before its terminal event was delivered.
                # Restore the previous binding only if no newer turn has consumed the completed state.
                if (focus is None or turn.answer.status == "cancelled" or session is None
                        or session.active_turn is not None or session.last_terminal_turn != turn_id):
                    return False
                session.successful = turn.previous_successful
                session.memory = turn.previous_memory
                session.pending = turn.previous_pending
                session.pending_expires = turn.previous_pending_expires
            turn.answer = cancelled_answer(turn_id, turn.revision)
            turn.expires_at = now + self.ttl_seconds
            if session is not None and session.active_turn == turn_id:
                session.active_turn = None
                session.last_terminal_turn = turn_id
            return True
