"""Structured intent interpretation and conservative mathematical speech normalization."""

import re
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from ..config import PipelineConfig
from ..contracts import RequestContext, TurnMemory, require_text, require_text_tuple
from ..errors import InputValidationError, OutputValidationError, PipelineError, ProviderError, ProviderTimeoutError
from ..graph.build import relation_rule
from ..graph.schema import normalize_label
from ..ports import IntentPort
from .errors import PlanValidationError
from .rules import decimal_text, parse_decimal

Operation = Literal["READ", "DESCRIBE", "VALUE_AT", "COMPARE_AT", "EXTREMUM", "TABLE_LOOKUP", "FOLLOW_EDGE", "EXPLAIN", "FOLLOW_UP", "UNKNOWN"]
OPERATIONS = ("READ", "DESCRIBE", "VALUE_AT", "COMPARE_AT", "EXTREMUM", "TABLE_LOOKUP", "FOLLOW_EDGE", "EXPLAIN", "FOLLOW_UP", "UNKNOWN")
_SMALL = {word: i for i, word in enumerate(("zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
                                            "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"))}
_TENS = {word: 10 * i for i, word in enumerate(("twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"), 2)}
_NUMBER_WORDS = (*_SMALL, *_TENS, "hundred", "thousand", "and", "point", "minus", "negative", "positive", "plus")
_WORD_PATTERN = "|".join(_NUMBER_WORDS)
_NUMBER_PHRASE = rf"(?:(?:[+-]?(?:\d+(?:\.\d+)?|\.\d+)|(?:{_WORD_PATTERN}))(?:[ -]+(?:{_WORD_PATTERN}|\d+(?:\.\d+)?|\.\d+))*)"


def _whole_number(words: list[str]) -> int:
    """Parse conventional English whole numbers through 999,999 with explicit grouping."""
    if not words:
        raise PlanValidationError("Missing number words.")
    if "thousand" in words:
        index = words.index("thousand")
        if words.count("thousand") != 1 or not 1 <= index <= 4:
            raise PlanValidationError("Ambiguous thousand grouping.")
        prefix = _whole_number(words[:index])
        if not 1 <= prefix <= 999:
            raise PlanValidationError("Invalid thousand grouping.")
        tail = words[index + 1:]
        if tail[:1] == ["and"]:
            tail = tail[1:]
        value = _whole_number(tail) if tail else 0
        if value >= 1000:
            raise PlanValidationError("Invalid thousand remainder.")
        return prefix * 1000 + value
    total = 0
    if len(words) >= 2 and words[1] == "hundred" and words[0] in _SMALL and 1 <= _SMALL[words[0]] <= 9:
        total = _SMALL[words[0]] * 100
        words = words[2:]
        if words[:1] == ["and"]:
            words = words[1:]
        if not words:
            return total
    if len(words) == 1 and words[0] in _SMALL:
        return total + _SMALL[words[0]]
    if words and words[0] in _TENS:
        if len(words) == 1:
            return total + _TENS[words[0]]
        if len(words) == 2 and words[1] in _SMALL and 1 <= _SMALL[words[1]] <= 9:
            return total + _TENS[words[0]] + _SMALL[words[1]]
    raise PlanValidationError("Ambiguous or unsupported number words.")


def normalize_math_number(text: str) -> Decimal:
    """Normalize explicit signed decimals and conventional English number phrases."""
    require_text(text, "mathematical number")
    normalized = normalize_label(text).replace("−", "-")
    try:
        return parse_decimal(normalized)
    except PlanValidationError:
        pass
    symbol_sign = -1 if normalized.startswith("-") else 1
    if normalized.startswith(("-", "+")):
        normalized = normalized[1:]
    words = normalized.replace("-", " ").split()
    sign = -1 if words and words[0] in ("negative", "minus") else symbol_sign
    if words and words[0] in ("negative", "minus", "positive", "plus"):
        words = words[1:]
    if not words:
        raise PlanValidationError("Missing signed number.")
    if len(words) == 1 and re.fullmatch(r"\d+(?:\.\d+)?|\.\d+", words[0]):
        return parse_decimal(("-" if sign < 0 else "") + words[0])
    if "point" in words:
        if words.count("point") != 1:
            raise PlanValidationError("Ambiguous decimal point.")
        index = words.index("point")
        head = words[:index]
        # Recognisers often mix words and digits ("2 point 5", "point 75"): accept digit strings on either side.
        whole = int(head[0]) if len(head) == 1 and head[0].isdigit() else _whole_number(head) if head else 0
        digits = []
        for word in words[index + 1:]:
            if word.isdigit():
                digits.extend(word)
            elif word in _SMALL and _SMALL[word] <= 9:
                digits.append(str(_SMALL[word]))
            else:
                raise PlanValidationError("Decimal speech requires individual digits.")
        if not digits:
            raise PlanValidationError("Decimal speech requires individual digits.")
        number = f"{whole}." + "".join(digits)
    else:
        number = str(_whole_number(words))
    return parse_decimal(("-" if sign < 0 else "") + number)


@dataclass(frozen=True, slots=True)
class MathParameter:
    values: tuple[Decimal, ...]
    explicit: bool
    ambiguous: bool = False


def extract_x(text: str) -> MathParameter:
    """Independently identify explicit x parameters, including ambiguous alternatives."""
    require_text(text, "question")
    # Speech recognisers insert pause commas inside spoken numbers ("at, negative, 2.5"); a comma followed by
    # a space is punctuation, not a digit separator ("1,000" has no space and is left untouched).
    normalized = re.sub(r",\s+", " ", normalize_label(text).replace("−", "-"))
    patterns = (
        rf"\bx\s*(?:=|equals?(?:\s+to)?|is(?:\s+equal\s+to)?)\s*({_NUMBER_PHRASE})\b",
        rf"\bat\s+(?:x\s*(?:=|equals?(?:\s+to)?|is(?:\s+equal\s+to)?)?\s*)?({_NUMBER_PHRASE})\b",
        rf"\b[a-z][a-z0-9_]*\(\s*({_NUMBER_PHRASE})\s*\)",
    )
    values = []
    invalid = False
    matched = False
    for pattern in patterns:
        for match in re.finditer(pattern, normalized):
            matched = True
            phrase = match.group(1)
            # A dangling conjunction often marks the next clause, not part of a number.
            if phrase.endswith(" and"):
                phrase = phrase[:-4]
            try:
                number = normalize_math_number(phrase)
                if number not in values:
                    values.append(number)
            except PlanValidationError:
                invalid = True
            rest = normalized[match.end():]
            alternate = re.match(rf"\s+or\s+({_NUMBER_PHRASE})\b", rest)
            if alternate:
                try:
                    other = normalize_math_number(alternate.group(1))
                    if other not in values:
                        values.append(other)
                except PlanValidationError:
                    invalid = True
            # Arithmetic or a thousands separator after the number: do not truncate silently ("1,000" is not 1).
            if re.match(r"\s*[+*/^]|\s*-\s*\d|,\d", rest):
                invalid = True
    explicit = matched or bool(re.search(r"\bx\s*(?:=|equals?)|\bat\s+x\b", normalized))
    return MathParameter(tuple(values), explicit, invalid or len(values) > 1)


@dataclass(frozen=True, slots=True)
class IntentCandidate:
    """Constrained interpretation proposed by a local rule adapter or a neural provider."""

    operation: Operation
    mentions: tuple[str, ...] = ()
    x: Decimal | None = None
    x_explicit: bool = False
    unit: str | None = None
    extremum: Literal["minimum", "maximum", "vertex"] | None = None
    predicate: str | None = None
    direction: Literal["outgoing", "incoming"] | None = None
    missing_slots: tuple[str, ...] = ()
    spans: tuple[str, ...] = ()

    def __post_init__(self) -> None:
        if self.operation not in OPERATIONS or type(self.x_explicit) is not bool:
            raise InputValidationError("Unknown reasoning intent operation.")
        require_text_tuple(self.mentions, "entity mentions", unique=False)
        require_text_tuple(self.missing_slots, "missing slots")
        require_text_tuple(self.spans, "original spans", unique=False)
        if len(self.mentions) > 3 or len(self.spans) > 8 or any(slot not in ("entity", "lhs", "rhs", "x", "table", "row", "column", "relation", "intent") for slot in self.missing_slots):
            raise InputValidationError("Intent exceeds the supported slot contract.")
        if self.x is not None:
            parse_decimal(self.x)
        if self.unit is not None:
            require_text(self.unit, "requested unit")
        if self.extremum not in (None, "minimum", "maximum", "vertex") or self.direction not in (None, "outgoing", "incoming"):
            raise InputValidationError("Unsupported extremum or relation direction.")
        if self.predicate is not None:
            relation_rule(self.predicate)


def _occurs(text: str, phrase: str) -> bool:
    """Require a candidate span to occur as a complete phrase in the learner text."""
    return re.search(r"(?<!\w)" + re.escape(normalize_label(phrase)) + r"(?!\w)", normalize_label(text)) is not None


def decode_candidate(raw: dict, text: str, parameter: MathParameter) -> IntentCandidate:
    """Validate the provider's closed JSON shape and reconcile its numeric proposal with the utterance."""
    allowed = {"operation", "mentions", "x", "unit", "extremum", "predicate", "direction", "missing_slots", "spans"}
    if not isinstance(raw, dict) or not raw.keys() <= allowed or "operation" not in raw:
        raise OutputValidationError("Intent adapter returned an unsupported candidate schema.")
    values = raw.copy()
    for key in ("mentions", "missing_slots", "spans"):
        value = values.get(key, ())
        if not isinstance(value, (list, tuple)) or any(not isinstance(item, str) or not item.strip() for item in value):
            raise OutputValidationError("Intent candidate sequences must contain strings.")
        values[key] = tuple(value)
    try:
        for phrase in (*values["mentions"], *values["spans"]):
            if not _occurs(text, phrase):
                raise OutputValidationError("Intent contains a mention not present in the question.")
        if values.get("unit") is not None and (not isinstance(values["unit"], str) or not _occurs(text, values["unit"])):
            raise OutputValidationError("Requested unit is not present in the question.")
        proposed = parse_decimal(values["x"]) if values.get("x") is not None else None
        if values["operation"] == "FOLLOW_UP" and not parameter.explicit:
            try:
                parameter = MathParameter((normalize_math_number(text.strip(" ?.!,")),), True)
            except PlanValidationError:
                pass
        missing = list(values["missing_slots"])
        if parameter.explicit and (parameter.ambiguous or len(parameter.values) != 1 or (proposed is not None and proposed != parameter.values[0])):
            values["x"] = None
            if "x" not in missing:
                missing.append("x")
        elif parameter.explicit:
            values["x"] = parameter.values[0]
            missing = [slot for slot in missing if slot != "x"]
        elif proposed is not None:
            raise OutputValidationError("Intent adapter proposed an x value absent from the question.")
        else:
            values["x"] = None
        values["x_explicit"] = parameter.explicit
        values["missing_slots"] = tuple(missing)
        return IntentCandidate(**values)
    except OutputValidationError:
        raise
    except (PipelineError, TypeError, ValueError) as exc:
        raise OutputValidationError("Intent adapter returned invalid candidate data.") from exc


def parse_intent(text: str, glossary: tuple[str, ...], memory: TurnMemory | None, context: RequestContext,
                 config: PipelineConfig, provider: IntentPort) -> tuple[IntentCandidate, ...]:
    """Call the injected interpretation port once and validate a bounded set of candidates."""
    require_text(text, "question")
    require_text_tuple(glossary, "glossary", unique=False)
    if len(text) > 2000 or len(glossary) > 128:
        raise InputValidationError("Question or intent glossary exceeds the configured boundary.")
    parameter = extract_x(text)
    try:
        response = provider.parse_intent(text, glossary, memory, context, config)
    except PipelineError:
        raise
    except TimeoutError as exc:
        raise ProviderTimeoutError("Intent adapter timed out.") from exc
    except Exception as exc:
        raise ProviderError("Intent adapter failed.") from exc
    if type(response) is not tuple or not 1 <= len(response) <= 4:
        raise OutputValidationError("Intent adapter must return one to four candidate dictionaries.")
    return tuple(dict.fromkeys(decode_candidate(raw, text, parameter) for raw in response))


def _find_mentions(text: str, glossary: tuple[str, ...]) -> tuple[str, ...]:
    """Find longest non-overlapping glossary and deictic mentions in source order."""
    labels = set(glossary) | {"this one", "this curve", "this", "selected curve", "selected", "other one", "other curve", "other"}
    for label in tuple(labels):
        if label.casefold().endswith((" curve", " line")):
            labels.add(label.rsplit(" ", 1)[0] + " one")
    matches = []
    for label in labels:
        for match in re.finditer(r"(?<!\w)" + re.escape(label) + r"(?!\w)", text, flags=re.IGNORECASE):
            matches.append((match.start(), match.end(), match.group()))
    chosen = []
    end = -1
    for start, stop, value in sorted(matches, key=lambda item: (item[0], -(item[1] - item[0]))):
        if start >= end:
            chosen.append(value)
            end = stop
    return tuple(chosen)


class RuleIntentProvider:
    """Deterministic interpretation adapter for prepared source regression and local tests."""

    def parse_intent(self, text: str, glossary: tuple[str, ...], memory: TurnMemory | None,
                     context: RequestContext, config: PipelineConfig) -> tuple[dict, ...]:
        """Classify a small explicit language grammar without calculating an answer."""
        normalized = text.strip().casefold()
        mentions = _find_mentions(text, glossary)
        operation = "UNKNOWN"
        payload = {}
        parameter = extract_x(text)
        if re.match(r"^(?:and\s+)?(?:at\b|x\s*(?:=|equals?))", normalized):
            operation = "FOLLOW_UP"
        elif re.search(r"\b(?:compare|difference|higher|lower|greater|less)\b|\bthan\b", normalized):
            operation = "COMPARE_AT"
            split = re.split(r"\bthan\b|\bversus\b|\bvs\b|\band\b|\bor\b", text, maxsplit=1, flags=re.IGNORECASE)
            if len(split) == 2:
                left, right = _find_mentions(split[0], glossary), _find_mentions(split[1], glossary)
                if left and right:
                    mentions = (left[-1], right[0])
                elif left:
                    mentions = left[-1:]
                    payload["missing_slots"] = ["rhs"]
                elif right:
                    mentions = right[:1]
                    payload["missing_slots"] = ["lhs"]
        elif re.search(r"\b(?:vertex|minimum|maximum|lowest|highest)\b", normalized):
            operation = "EXTREMUM"
            payload["extremum"] = "vertex" if "vertex" in normalized else "minimum" if re.search(r"\b(?:minimum|lowest)\b", normalized) else "maximum"
        elif re.search(r"\b(?:row|column|cell|table)\b", normalized):
            operation = "TABLE_LOOKUP"
        elif re.search(r"\b(?:what changed|supersedes|replaced)\b", normalized):
            operation = "FOLLOW_EDGE"
            payload["predicate"] = "SUPERSEDES"
            payload["direction"] = "outgoing"
        elif re.search(r"\b(?:next|previous|flows? to|follow)\b", normalized):
            operation = "FOLLOW_EDGE"
            payload["direction"] = "incoming" if "previous" in normalized else "outgoing"
            if re.search(r"\bflow", normalized):
                payload["predicate"] = "FLOWS_TO"
        elif re.match(r"^(?:please\s+)?(?:read|describe)\b", normalized):
            operation = "READ" if re.search(r"\bread\b", normalized) else "DESCRIBE"
            mentions = ()
        elif re.search(r"\b(?:explain|why)\b", normalized):
            operation = "EXPLAIN"
        elif parameter.explicit or re.search(r"\b(?:value|height)\b", normalized):
            operation = "VALUE_AT"
        else:
            try:
                normalize_math_number(text.strip(" ?.!,"))
                operation = "FOLLOW_UP"
            except PlanValidationError:
                if mentions and (memory is not None or normalized.strip(" ?.!,") == mentions[0].casefold()):
                    operation = "FOLLOW_UP"
        if operation in ("VALUE_AT", "COMPARE_AT", "EXTREMUM", "TABLE_LOOKUP"):
            # Only explicit unit requests; do not confuse "in this table" with a unit.
            match = re.search(r"\bin\s+(?:(?:units?\s+of)\s+([a-zA-Z]+)|"
                              r"(kg|g|mg|km|m|cm|mm|seconds?|minutes?|hours?|metres?|meters?|litres?|liters?|grams?|kilograms?|pounds?|units?))\b",
                              text, flags=re.IGNORECASE)
            if match:
                payload["unit"] = match.group(1) or match.group(2)
        return ({"operation": operation, "mentions": list(mentions[:3]), "spans": list(mentions[:3]), **payload},)
