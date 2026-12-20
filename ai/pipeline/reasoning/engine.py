"""End-to-end typed question orchestration with explicit failure and memory handling."""

import logging

from ..config import PipelineConfig
from ..contracts import Answer, Focus, RequestContext, require_text
from ..errors import AccessDeniedError, InputValidationError, OutputValidationError, ProviderError, ProviderTimeoutError
from ..graph.schema import GraphIntegrityError, GraphRef, GraphSnapshot, RevisionScope
from ..graph.search import validate_focus
from ..graph.store import GraphStore
from ..ports import IntentPort
from .errors import InsufficientEvidenceError, PlanValidationError
from .grounding import fetch_support
from .intent import parse_intent
from .memory import TurnStateStore
from .plans import compile_plan, execute_plan, validate_plan, verify_answer
from .resolution import BoundIntent, build_glossary, choose_clarification, resolve_followup

logger = logging.getLogger("pipeline.reasoning")

_OPERATION_WORDS = {"VALUE_AT": "a function value", "COMPARE_AT": "a comparison of two curves",
                    "EXTREMUM": "a minimum or maximum", "TABLE_LOOKUP": "a table value", "FOLLOW_EDGE": "what comes next",
                    "READ": "reading the text", "DESCRIBE": "a description", "EXPLAIN": "an explanation"}


class ReasoningEngine:
    """Scoped graph-backed question engine with replaceable intent interpretation."""

    def __init__(self, store: GraphStore, intent: IntentPort, config: PipelineConfig,
                 state: TurnStateStore | None = None) -> None:
        if not callable(getattr(store, "snapshot", None)) or not callable(getattr(intent, "parse_intent", None)):
            raise InputValidationError("Reasoning requires graph storage and an intent adapter.")
        if not isinstance(config, PipelineConfig) or (state is not None and not isinstance(state, TurnStateStore)):
            raise InputValidationError("Reasoning requires valid configuration and session state.")
        self.store = store
        self.intent = intent
        self.config = config
        self.state = TurnStateStore() if state is None else state

    def _snapshot_for_focus(self, focus: Focus, context: RequestContext) -> GraphSnapshot:
        """Validate the pinned source and authorised graph mode before any reasoning or recording."""
        if not isinstance(focus, Focus) or not isinstance(context, RequestContext):
            raise InputValidationError("Question requires a typed Focus and authorised RequestContext.")
        context.require_lesson(focus.lesson_id, context.owner_scope)
        ref = GraphRef(RevisionScope(context.owner_scope, focus.lesson_id, focus.revision))
        snapshot = self.store.snapshot(context, ref)
        if snapshot.spec.mode != self.config.mode:
            raise GraphIntegrityError("Reasoning mode does not match the pinned source revision.")
        validate_focus(snapshot, focus)
        return snapshot

    def prepare_focus(self, focus: Focus, context: RequestContext) -> tuple[str, ...]:
        """Authorise and freeze a valid graph selection, returning a bounded ASR glossary."""
        return build_glossary(self._snapshot_for_focus(focus, context), focus)

    def ask_detailed(self, focus: Focus, text: str, session_id: str, turn_id: str, context: RequestContext) -> Answer:
        """Interpret, bind, validate, execute and verify a typed question against a pinned revision."""
        if not isinstance(focus, Focus) or not isinstance(context, RequestContext):
            raise InputValidationError("Question requires a typed Focus and authorised RequestContext.")
        require_text(text, "question")
        if len(text) > 2000:
            raise InputValidationError("Question exceeds the supported input length.")
        require_text(session_id, "session_id")
        require_text(turn_id, "turn_id")
        if session_id != context.session_id:
            raise AccessDeniedError("Question session does not match the authorised context.")
        snapshot = self._snapshot_for_focus(focus, context)
        lease = self.state.begin_turn(context, focus, turn_id, text)
        if lease.cached is not None:
            return lease.cached
        bound: BoundIntent | None = None
        try:
            glossary = build_glossary(snapshot, focus)
            candidates = parse_intent(text, glossary, lease.memory, context, self.config, self.intent)
            meanings = tuple(dict.fromkeys(resolve_followup(candidate, focus, snapshot, lease.previous) for candidate in candidates))
            viable = tuple(meaning for meaning in meanings if meaning.ready and meaning.operation != "UNKNOWN")
            if len(meanings) > 1 and len(viable) == 1:
                # Several readings were proposed but only one binds to this material: use it, never guess between two.
                meanings = viable
            if len(meanings) > 1:
                kinds = tuple(dict.fromkeys(_OPERATION_WORDS.get(meaning.operation, "something else")
                                            for meaning in (viable or meanings)))
                question = ("Do you mean " + " or ".join(kinds) + "?" if len(kinds) > 1
                            else "Which interpretation did you mean? Please specify the operation and entities.")
                answer = Answer(turn_id, "clarify", None, question, True, (), (), focus.revision, question)
            else:
                bound = meanings[0]
                if bound.operation == "UNKNOWN":
                    reason = "I do not have a supported source-based operation for that question."
                    answer = Answer(turn_id, "insufficient", reason, reason, True, (), (), focus.revision)
                elif not bound.ready:
                    question = choose_clarification(bound.issues)
                    answer = Answer(turn_id, "clarify", None, question, True, (), (), focus.revision, question)
                else:
                    support = fetch_support(bound, snapshot)
                    plan = compile_plan(bound, support)
                    checked = validate_plan(plan, support, self.config.max_plan_steps)
                    draft = execute_plan(checked)
                    answer = verify_answer(checked, draft, support, turn_id)
        except (InsufficientEvidenceError, PlanValidationError) as exc:
            reason = str(exc)
            answer = Answer(turn_id, "insufficient", reason, reason, True, (), (), focus.revision)
        except ProviderTimeoutError:
            reason = "The question interpretation service timed out. Please try again."
            answer = Answer(turn_id, "failed", reason, reason, True, (), (), focus.revision)
        except (ProviderError, OutputValidationError):
            reason = "The question interpretation service returned an invalid or unavailable result."
            answer = Answer(turn_id, "failed", reason, reason, True, (), (), focus.revision)
        except Exception as exc:
            # Do not leave a running lease or log a raw question, provider response or source text.
            logger.error("reasoning_turn_failed", extra={"failure_type": type(exc).__name__})
            reason = "I could not safely complete this question."
            answer = Answer(turn_id, "failed", reason, reason, True, (), (), focus.revision)
        terminal = self.state.commit_turn(lease, answer, bound)
        logger.info("reasoning_turn_terminal", extra={"reasoning_status": terminal.status})
        return terminal

    def cancel_turn(self, context: RequestContext, session_id: str, turn_id: str, *, focus: Focus | None = None) -> bool:
        """Cancel an active reasoning turn without altering prior verified semantics."""
        if not isinstance(context, RequestContext) or session_id != context.session_id:
            raise AccessDeniedError("Cancellation session does not match the authorised context.")
        return self.state.cancel_turn(context, turn_id, focus=focus)
