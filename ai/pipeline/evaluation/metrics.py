"""Evaluation metrics shared by live tests and Phase 8. Deterministic, no model calls."""

from __future__ import annotations

import re

_ONES = ("zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
         "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen")
_TENS = ("", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety")
_CONTRACTIONS = {"what's": "what is", "it's": "it is", "that's": "that is", "where's": "where is", "who's": "who is"}


def _int_words(value: int) -> list[str]:
    if value < 20:
        return [_ONES[value]]
    if value < 100:
        return [_TENS[value // 10]] + ([_ONES[value % 10]] if value % 10 else [])
    if value < 1000:
        rest = value % 100
        return [_ONES[value // 100], "hundred"] + (_int_words(rest) if rest else [])
    return [str(value)]


def number_words(token: str) -> list[str]:
    """Spell a plain decimal token the way it is usually spoken: -2.5 -> negative two point five."""
    words = []
    if token.startswith(("-", "−")):
        words.append("negative")
        token = token[1:]
    whole, _, fraction = token.partition(".")
    if whole:
        words += _int_words(int(whole))
    if fraction:
        words.append("point")
        words += [_ONES[int(digit)] for digit in fraction]
    return words


def normalise_words(text: str) -> list[str]:
    """Lower-case, expand contractions, spell digits and unify minus/negative and = for fair WER."""
    text = text.lower().replace("−", "-")
    for short, full in _CONTRACTIONS.items():
        text = text.replace(short, full)
    text = re.sub(r"\s*=\s*", " equals ", text)
    words = []
    for token in re.findall(r"-?\d*\.?\d+|[a-z]+(?:'[a-z]+)?", text):
        if re.fullmatch(r"-?\d*\.?\d+", token):
            words += number_words(token)
        else:
            words.append("negative" if token == "minus" else token)
    return words


def word_error_rate(reference: str, hypothesis: str) -> tuple[float, int, int]:
    """Return (WER, edit distance, reference word count) after normalise_words."""
    ref, hyp = normalise_words(reference), normalise_words(hypothesis)
    previous = list(range(len(hyp) + 1))
    for i, word in enumerate(ref, 1):
        current = [i]
        for j, other in enumerate(hyp, 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (word != other)))
        previous = current
    distance = previous[-1]
    return (distance / len(ref) if ref else float(distance > 0)), distance, len(ref)
