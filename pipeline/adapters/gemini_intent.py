"""Neural intent interpretation with a Gemini model and schema-constrained JSON output.

Design §8 parse_intent: the model turns a learner question into candidate meanings only.
It never sees evidence values or answer keys and is instructed never to compute an answer.
All output is re-validated by reasoning.intent.decode_candidate, which rejects any mention,
unit or x value that does not literally occur in the question.

Data sent to the provider: the question text, the bounded visible-label glossary of the
selected lesson revision, and the previous turn's operation name and x value. No learner
identity, session identifiers, source evidence or raw audio are sent.
"""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass

from ..config import PipelineConfig
from ..contracts import RequestContext, TurnMemory
from ..errors import ConfigurationError, OutputValidationError, ProviderError
from ..reasoning.intent import OPERATIONS, _occurs
from .credentials import require_secret

logger = logging.getLogger("pipeline.adapters.gemini_intent")

SLOTS = ("entity", "lhs", "rhs", "x", "table", "row", "column", "relation", "intent")
_ALLOWED = ("operation", "mentions", "x", "unit", "extremum", "predicate", "direction", "missing_slots", "spans")
_TRANSIENT = {429, 500, 502, 503, 504}

SYSTEM_INSTRUCTION = """You interpret a student's question about the learning material they have selected.
You only classify the question. Never answer it, never calculate, never add facts.

Return JSON {"candidates": [...]} with 1 to 4 candidate interpretations, most likely first.
Return more than one candidate only when the question genuinely has several readings.

Operations:
- VALUE_AT: value of one function/curve at some x ("what is g at 2", "how high is this one here").
- COMPARE_AT: compare two functions/curves at an x ("how much higher is A than B", "difference between f and g at 1").
- EXTREMUM: minimum, maximum or vertex of a curve. Set "extremum" to minimum, maximum or vertex.
- TABLE_LOOKUP: a value in a table cell. mentions = [row phrase, column phrase], e.g. in "what is the height at
  2 seconds" the row phrase is "2 seconds" and the column phrase is "the height". Add a table phrase first only if
  the question names a table.
- FOLLOW_EDGE: what comes next or before in a diagram, or what changed over time in a video.
  Diagram flow: predicate FLOWS_TO, direction outgoing for "what comes after/next", incoming for "what comes before".
  Video change: predicate SUPERSEDES. "What changed (here/now)?" or "what was there before?" -> direction outgoing
  (the current state replaced an earlier one). "What does this change into / what happens to it later?" -> incoming.
- READ: read the selected text aloud. DESCRIBE: describe the selected item.
- EXPLAIN: why/explain questions about the material.
- FOLLOW_UP: a fragment that only makes sense as a continuation of the previous turn, such as
  "and at one?", "what about x equals four", "and the dashed one?". Use it only when previous_turn is given
  or the question is just a number or a label.
- UNKNOWN: unrelated to the material, or no supported reading. Then set missing_slots to ["intent"].

Field rules:
- "mentions": the phrases the question uses to refer to items, copied EXACTLY as written in the question
  (same words, same order), at most 3. Include deictic phrases such as "this one", "this curve", "the other one".
  For COMPARE_AT give them in order [first operand, second operand]: the item being described comes first.
  In "how much higher is A than B" and in "how far above B is A", A is first.
  If the student says "this" or "it" for the first operand, use that exact phrase.
  Do not invent names; visible_labels only help you recognise which words are labels.
  Questions may come from speech recognition and contain stray, repeated or misheard words. Never correct
  the text inside a phrase you copy: choose the shortest exact substring that still identifies the item
  (skip a stray leading word rather than rewriting the phrase).
- "spans": the same exact phrases as mentions, plus any other key phrases you relied on, copied verbatim.
- "x": only if the question itself states the x value. Write it as a plain decimal string ("3", "-1.5", "0").
  "negative two" becomes "-2". A spoken "point" is a decimal point: "point 5" is "0.5", "two point seven five"
  is "2.75". Never infer x from context, the cursor or previous turns.
- "unit": only if the question explicitly asks for a unit, copied exactly as written.
- "missing_slots": slots the question leaves undetermined that the material cannot fill from the student's
  selection. Allowed: entity, lhs, rhs, x, table, row, column, relation, intent.
  An omitted x is NOT missing: the student's selected x is used. A missing comparison partner is "rhs".
- If a spoken number is unclear (for example "four" could be "for"), do not guess: omit x and add "x" to missing_slots.
"""

RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "candidates": {
            "type": "array", "minItems": 1, "maxItems": 4,
            "items": {
                "type": "object",
                "properties": {
                    "operation": {"type": "string", "enum": list(OPERATIONS)},
                    "mentions": {"type": "array", "items": {"type": "string"}, "maxItems": 3},
                    "x": {"type": "string"},
                    "unit": {"type": "string"},
                    "extremum": {"type": "string", "enum": ["minimum", "maximum", "vertex"]},
                    "predicate": {"type": "string", "enum": ["FLOWS_TO", "SUPERSEDES"]},
                    "direction": {"type": "string", "enum": ["outgoing", "incoming"]},
                    "missing_slots": {"type": "array", "items": {"type": "string", "enum": list(SLOTS)}},
                    "spans": {"type": "array", "items": {"type": "string"}, "maxItems": 8},
                },
                "required": ["operation", "mentions", "missing_slots", "spans"],
            },
        },
    },
    "required": ["candidates"],
}


@dataclass(frozen=True, slots=True)
class CallRecord:
    """Per-call operational metadata. Contains no question text or model output."""

    model: str
    latency_ms: int
    input_tokens: int | None
    output_tokens: int | None
    attempts: int
    ok: bool


def build_request(text: str, glossary: tuple[str, ...], memory: TurnMemory | None) -> str:
    """Serialise only the minimum context the model needs."""
    previous = None
    if memory is not None:
        previous = {"operation": memory.previous_operation,
                    "x": None if memory.last_x is None else format(memory.last_x, "g")}
    return json.dumps({"question": text, "visible_labels": list(glossary), "previous_turn": previous}, ensure_ascii=False)


def sanitise_candidates(payload: object) -> tuple[dict, ...]:
    """Reduce the model JSON to the closed candidate schema; full semantic checks follow in decode_candidate."""
    if not isinstance(payload, dict) or not isinstance(payload.get("candidates"), list):
        raise OutputValidationError("Intent model returned no candidate list.")
    result = []
    for raw in payload["candidates"][:4]:
        if not isinstance(raw, dict) or raw.get("operation") not in OPERATIONS:
            raise OutputValidationError("Intent model returned an invalid candidate.")
        clean = {}
        for key in _ALLOWED:
            value = raw.get(key)
            if value is None or value == "":
                continue
            clean[key] = value
        for key in ("mentions", "missing_slots", "spans"):
            clean[key] = [item for item in clean.get(key, []) if isinstance(item, str) and item.strip()]
        result.append(clean)
    if not result:
        raise OutputValidationError("Intent model returned an empty candidate list.")
    return tuple(result)


class GeminiIntentProvider:
    """IntentPort implementation backed by the Gemini API (google-genai SDK)."""

    def __init__(self, model: str, *, api_key: str | None = None, client: object | None = None,
                 timeout_seconds: int = 30, max_calls: int = 500, thinking_level: str | None = None) -> None:
        if not isinstance(model, str) or not model.strip():
            raise ConfigurationError("Set DRISHTIAI_INTENT_MODEL to a Gemini model identifier.")
        if type(max_calls) is not int or max_calls <= 0:
            raise ConfigurationError("max_calls must be a positive integer.")
        self.model = model.strip()
        if thinking_level is not None and thinking_level.upper() not in ("MINIMAL", "LOW", "MEDIUM", "HIGH"):
            raise ConfigurationError("DRISHTIAI_INTENT_THINKING must be minimal, low, medium or high.")
        self.thinking_level = thinking_level.upper() if thinking_level else None  # None = model default
        self.timeout_seconds = timeout_seconds
        self.max_calls = max_calls
        self.calls: list[CallRecord] = []
        self.last_candidates: tuple[dict, ...] = ()  # in-memory only, for evaluation evidence
        self.last_rejections: list[str] = []  # phrases sent back for re-quoting in the last call
        self.last_error: str | None = None  # type and message of the last failure (no question text)
        if client is None:
            key = api_key or require_secret("GEMINI_API_KEY")
            try:
                from google import genai
            except ImportError as exc:
                raise ConfigurationError("Install google-genai to use the Gemini intent adapter.") from exc
            client = genai.Client(api_key=key, http_options={"timeout": timeout_seconds * 1000})
        if not callable(getattr(getattr(client, "models", None), "generate_content", None)):
            raise ConfigurationError("Gemini client must expose models.generate_content.")
        self._client = client

    @classmethod
    def from_config(cls, config: PipelineConfig, **kwargs) -> "GeminiIntentProvider":
        """Construct from PipelineConfig.intent_model; DRISHTIAI_INTENT_THINKING optionally sets the thinking level."""
        if "thinking_level" not in kwargs:
            import os
            from .credentials import read_env_file
            kwargs["thinking_level"] = ({**read_env_file(), **os.environ}.get("DRISHTIAI_INTENT_THINKING") or None)
        return cls(config.intent_model or "", timeout_seconds=config.provider_timeout_seconds, **kwargs)

    def _generate(self, request: str):
        config = {
            "system_instruction": SYSTEM_INSTRUCTION,
            "response_mime_type": "application/json",
            "response_json_schema": RESPONSE_SCHEMA,
            "temperature": 0,
            "max_output_tokens": 4096,  # thinking tokens share this budget; 1024 truncated JSON
        }
        if self.thinking_level:
            config["thinking_config"] = {"thinking_level": self.thinking_level}
        return self._client.models.generate_content(model=self.model, contents=request, config=config)

    def _call(self, request: str):
        """One model request with a single retry on transient HTTP failures. Returns (response, attempts)."""
        attempts = 0
        while True:
            attempts += 1
            try:
                return self._generate(request), attempts
            except Exception as exc:  # SDK errors carry an HTTP status in .code
                status = getattr(exc, "code", None)
                if attempts == 1 and status in _TRANSIENT:
                    time.sleep(1.0)
                    continue
                if status in (401, 403):
                    raise ProviderError("Gemini rejected the API key or model access.") from exc
                if "timeout" in type(exc).__name__.lower():
                    raise TimeoutError("Gemini intent request timed out.") from exc
                raise

    @staticmethod
    def _non_literal(text: str, candidates: tuple[dict, ...]) -> list[str]:
        """Phrases the reasoning validator will reject because they do not occur verbatim in the question."""
        bad = []
        for item in candidates:
            for phrase in (*item.get("mentions", ()), *((item["unit"],) if isinstance(item.get("unit"), str) else ())):
                if not _occurs(text, phrase):
                    bad.append(phrase)
        return list(dict.fromkeys(bad))

    def parse_intent(self, text: str, glossary: tuple[str, ...], memory: TurnMemory | None,
                     context: RequestContext, config: PipelineConfig) -> tuple[dict, ...]:
        """Interpret the question; if quoted phrases are not verbatim, ask the model once to re-quote them.

        The literal-occurrence rule itself is unchanged: reasoning.intent.decode_candidate still rejects any
        mention that is not in the question. Non-literal supporting spans are dropped (they carry no binding).
        """
        if len(self.calls) >= self.max_calls:
            raise ProviderError("Intent adapter call budget for this process is exhausted.")
        request = build_request(text, glossary, memory)
        self.last_rejections = []
        self.last_error = None
        self.last_candidates = ()
        try:
            return self._parse(text, request)
        except Exception as exc:
            self.last_error = f"{type(exc).__name__}: {str(getattr(exc, 'message', '') or exc)[:300]}"
            raise

    def _parse(self, text: str, request: str) -> tuple[dict, ...]:
        result: tuple[dict, ...] = ()
        for round_index in range(2):
            started = time.monotonic()
            response, attempts = None, 0
            try:
                response, attempts = self._call(request)
                try:
                    payload = json.loads(response.text or "")
                except (TypeError, ValueError) as exc:
                    raise OutputValidationError("Intent model returned malformed JSON.") from exc
                result = sanitise_candidates(payload)
            finally:
                usage = getattr(response, "usage_metadata", None)
                self.calls.append(CallRecord(self.model, int((time.monotonic() - started) * 1000),
                                             getattr(usage, "prompt_token_count", None),
                                             None if usage is None else (getattr(usage, "candidates_token_count", None) or 0)
                                             + (getattr(usage, "thoughts_token_count", None) or 0),
                                             max(attempts, 1), response is not None))
                logger.info("intent model=%s round=%d attempts=%d ok=%s", self.model, round_index, attempts, response is not None)
            result = tuple({**item, "spans": [span for span in item.get("spans", []) if _occurs(text, span)]}
                           for item in result)
            bad = self._non_literal(text, result)
            if not bad or round_index == 1 or len(self.calls) >= self.max_calls:
                break
            self.last_rejections = bad
            request = json.dumps({**json.loads(request), "correction":
                                  "These phrases are not exact substrings of the question: " + json.dumps(bad)
                                  + ". Copy every mention exactly as it appears in the question, including any"
                                  " transcription errors, or omit it and list the slot in missing_slots."},
                                 ensure_ascii=False)
        self.last_candidates = result
        return result
