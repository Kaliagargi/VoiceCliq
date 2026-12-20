"""Bounded session learning state and private practice rubrics."""

from dataclasses import dataclass, replace
from decimal import Decimal
from threading import RLock
from time import monotonic
from typing import Callable, Literal

from ..contracts import RequestContext, require_integer, require_text
from ..errors import AccessDeniedError, InputValidationError
from .contracts import (AttemptResult, ConceptSelection, ExplanationStyle, LearningProgress,
                        PracticeItem, SourcePair)


@dataclass(frozen=True, slots=True)
class _Rubric:
    item: PracticeItem
    kind: Literal["number", "text"]
    expected: str
    unit: str | None
    tolerance: Decimal
    derivation: tuple[str, ...]
    verified_explanation: str


class LearningState:
    """Private in-memory state scoped by owner and session, with bounded expiry."""

    def __init__(self, *, ttl_seconds: int = 1800, capacity: int = 256,
                 clock: Callable[[], float] = monotonic) -> None:
        require_integer(ttl_seconds, "learning state TTL", 1)
        require_integer(capacity, "learning state capacity", 1)
        if not callable(clock):
            raise InputValidationError("Learning state requires a clock.")
        self.ttl_seconds = ttl_seconds
        self.capacity = capacity
        self.clock = clock
        self._lock = RLock()
        self._rubrics: dict[tuple, tuple[float, _Rubric]] = {}
        self._attempts: dict[tuple, tuple[float, tuple[str, AttemptResult]]] = {}
        self._progress: dict[tuple, tuple[float, LearningProgress]] = {}
        self._pairs: dict[tuple, tuple[float, SourcePair]] = {}
        self._styles: dict[tuple, tuple[float, ExplanationStyle]] = {}

    @staticmethod
    def _scope(context: RequestContext) -> tuple[str, str]:
        if not isinstance(context, RequestContext):
            raise AccessDeniedError("Learning state requires an authorised session.")
        return context.owner_scope, context.session_id

    def _prune(self) -> None:
        now = self.clock()
        for cache in (self._rubrics, self._attempts, self._progress, self._pairs, self._styles):
            for key in tuple(cache):
                if cache[key][0] <= now:
                    del cache[key]

    def _save(self, cache: dict, key: tuple, value: object) -> None:
        if key not in cache and len(cache) >= self.capacity:
            oldest = min(cache, key=lambda item: cache[item][0])
            del cache[oldest]
        cache[key] = (self.clock() + self.ttl_seconds, value)

    @staticmethod
    def _require_concept(context: RequestContext, concept: ConceptSelection) -> None:
        context.require_lesson(concept.focus.lesson_id, context.owner_scope)

    def save_rubric(self, context: RequestContext, rubric: _Rubric) -> None:
        key = (*self._scope(context), rubric.item.item_id)
        self._require_concept(context, rubric.item.concept)
        with self._lock:
            self._prune()
            if key in self._rubrics:
                raise InputValidationError("Practice item ID already exists.")
            self._save(self._rubrics, key, rubric)

    def get_rubric(self, context: RequestContext, item_id: str, version: str) -> _Rubric:
        key = (*self._scope(context), item_id)
        require_text(item_id, "practice item ID")
        require_text(version, "practice version")
        with self._lock:
            self._prune()
            entry = self._rubrics.get(key)
            if entry is None:
                raise AccessDeniedError("Practice item is unavailable in this session.")
            rubric = entry[1]
            self._require_concept(context, rubric.item.concept)
            if rubric.item.version != version:
                raise InputValidationError("Practice version does not match the stored rubric.")
            return rubric

    def _progress_key(self, context: RequestContext, concept: ConceptSelection) -> tuple:
        self._require_concept(context, concept)
        return (*self._scope(context), concept.focus.lesson_id, concept.focus.revision, concept.node_id)

    def save_attempt(self, context: RequestContext, result: AttemptResult,
                     digest: str) -> AttemptResult:
        key = (*self._scope(context), result.attempt_id)
        with self._lock:
            rubric = self.get_rubric(context, result.item_id, result.version)
            previous = self._attempts.get(key)
            if previous is not None:
                previous_digest, previous_result = previous[1]
                if (previous_digest, previous_result.item_id, previous_result.version) != (digest, result.item_id, result.version):
                    raise InputValidationError("Attempt ID was already used for a different response.")
                return previous_result
            if len(self._attempts) >= self.capacity:
                raise InputValidationError("Practice attempt cache is full until earlier attempts expire.")
            self._save(self._attempts, key, (digest, result))
            if result.status != "clarify":
                progress_key = self._progress_key(context, rubric.item.concept)
                progress = self.get_progress(context, rubric.item.concept)
                progress = replace(progress, graded_attempts=progress.graded_attempts + 1,
                                   correct_attempts=progress.correct_attempts + (result.status == "correct"),
                                   last_status=result.status)
                self._save(self._progress, progress_key, progress)
            return result

    def get_attempt(self, context: RequestContext, attempt_id: str) -> tuple[AttemptResult, _Rubric]:
        require_text(attempt_id, "attempt ID")
        with self._lock:
            self._prune()
            entry = self._attempts.get((*self._scope(context), attempt_id))
            if entry is None:
                raise AccessDeniedError("Attempt is unavailable in this session.")
            result = entry[1][1]
            return result, self.get_rubric(context, result.item_id, result.version)

    def get_progress(self, context: RequestContext, concept: ConceptSelection) -> LearningProgress:
        key = self._progress_key(context, concept)
        with self._lock:
            self._prune()
            entry = self._progress.get(key)
            return replace(entry[1], concept=concept) if entry else LearningProgress(concept)

    def set_style(self, context: RequestContext, style: ExplanationStyle) -> None:
        if style not in ("auto", "brief", "guided"):
            raise InputValidationError("Choose auto, brief or guided explanations.")
        with self._lock:
            self._prune()
            self._save(self._styles, self._scope(context), style)

    def get_style(self, context: RequestContext) -> ExplanationStyle:
        with self._lock:
            self._prune()
            entry = self._styles.get(self._scope(context))
            return entry[1] if entry else "auto"

    def save_pair(self, context: RequestContext, pair: SourcePair) -> None:
        for focus in (pair.pdf, pair.video):
            context.require_lesson(focus.lesson_id, context.owner_scope)
        with self._lock:
            self._prune()
            key = (*self._scope(context), pair.pair_id)
            if key in self._pairs:
                raise InputValidationError("Source pair ID already exists.")
            self._save(self._pairs, key, pair)

    def get_pair(self, context: RequestContext, pair_id: str) -> SourcePair:
        require_text(pair_id, "pair ID")
        with self._lock:
            self._prune()
            entry = self._pairs.get((*self._scope(context), pair_id))
            if entry is None:
                raise AccessDeniedError("Source pair is unavailable in this session.")
            pair = entry[1]
            for focus in (pair.pdf, pair.video):
                context.require_lesson(focus.lesson_id, context.owner_scope)
            return pair

    def remove_pair(self, context: RequestContext, pair_id: str) -> None:
        with self._lock:
            self.get_pair(context, pair_id)
            del self._pairs[(*self._scope(context), pair_id)]
