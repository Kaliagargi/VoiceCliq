"""Provider-independent streaming ASR validation, final assembly and math ambiguity checks."""

import asyncio
import inspect
import re
import sys
from collections.abc import AsyncIterable, AsyncIterator

from ..config import PipelineConfig
from ..contracts import AudioSpec, RequestContext, require_integer, require_text_tuple
from ..errors import InputValidationError, OutputValidationError, PipelineError, ProviderError, ProviderTimeoutError
from ..graph.schema import normalize_label
from ..ports import SpeechRecognitionPort
from ..reasoning.errors import PlanValidationError
from ..reasoning.intent import extract_x, normalize_math_number
from .contracts import MathSpeechResult, Transcript, TranscriptAlternative, TranscriptSegment, UncertainSpan


def decode_segment(raw: dict, max_audio_ms: int) -> TranscriptSegment:
    """Decode the closed ASR segment schema and check timestamp and text bounds."""
    require_integer(max_audio_ms, "maximum audio milliseconds", 1)
    required = {"result_id", "start_ms", "end_ms", "text", "is_final"}
    allowed = required | {"alternatives", "uncertain_spans"}
    if not isinstance(raw, dict) or not required <= raw.keys() or not raw.keys() <= allowed:
        raise OutputValidationError("Speech adapter returned an unsupported segment schema.")
    try:
        values = dict(raw)
        alternatives = values.pop("alternatives", ())
        spans = values.pop("uncertain_spans", ())
        if not isinstance(alternatives, (list, tuple)) or not isinstance(spans, (list, tuple)):
            raise InputValidationError("Transcript alternatives and spans must be arrays.")
        if len(alternatives) > 10 or len(spans) > 64:
            raise InputValidationError("Transcript segment exceeds alternative or span limits.")
        alternatives = tuple(TranscriptAlternative(**item) for item in alternatives)
        converted_spans = []
        for item in spans:
            if not isinstance(item, dict) or not {"start", "end"} <= item.keys() or not item.keys() <= {"start", "end", "alternatives"}:
                raise InputValidationError("Invalid uncertain span schema.")
            choices = item.get("alternatives", ())
            if not isinstance(choices, (list, tuple)):
                raise InputValidationError("Uncertain alternatives must be an array.")
            converted_spans.append(UncertainSpan(item["start"], item["end"], tuple(choices)))
        segment = TranscriptSegment(**values, alternatives=alternatives, uncertain_spans=tuple(converted_spans))
        if segment.end_ms > max_audio_ms:
            raise InputValidationError("Speech segment timestamp exceeds the recording window.")
        return segment
    except (PipelineError, TypeError, ValueError) as exc:
        raise OutputValidationError("Speech adapter returned invalid transcript data.") from exc


async def transcribe_stream(frames: AsyncIterable[bytes], spec: AudioSpec, glossary: tuple[str, ...],
                            context: RequestContext, config: PipelineConfig, provider: SpeechRecognitionPort,
                            max_audio_ms: int) -> AsyncIterator[TranscriptSegment]:
    """Stream validated audio to an injected ASR port and yield only validated typed segments."""
    if not isinstance(spec, AudioSpec) or not isinstance(context, RequestContext) or not isinstance(config, PipelineConfig):
        raise InputValidationError("Streaming ASR requires typed audio, caller and provider configuration.")
    require_text_tuple(glossary, "ASR glossary", unique=False)
    if len(glossary) > 128 or sum(map(len, glossary)) > 4096:
        raise InputValidationError("ASR glossary exceeds the supported bounds.")
    require_integer(max_audio_ms, "maximum audio milliseconds", 1)
    if not callable(getattr(provider, "transcribe_stream", None)):
        raise InputValidationError("An explicit streaming ASR provider is required.")
    stream = None
    try:
        stream = provider.transcribe_stream(frames, spec, glossary, context, config)
        if not hasattr(stream, "__aiter__"):
            if inspect.iscoroutine(stream):
                stream.close()
            raise OutputValidationError("Speech adapter must return an asynchronous transcript stream.")
        async for raw in stream:
            yield decode_segment(raw, max_audio_ms)
    except asyncio.CancelledError:
        raise
    except PipelineError:
        raise
    except TimeoutError as exc:
        raise ProviderTimeoutError("Streaming speech adapter timed out.") from exc
    except Exception as exc:
        raise ProviderError("Streaming speech adapter failed.") from exc
    finally:
        close = getattr(stream, "aclose", None)
        if callable(close):
            primary = sys.exc_info()[1]
            try:
                await close()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                if primary is None:
                    raise ProviderError("Streaming speech adapter cleanup failed.") from exc
                primary.add_note(f"Speech adapter cleanup also failed: {type(exc).__name__}")


class TranscriptAssembler:
    """Keep only the latest partial and single final segment per provider result ID."""

    def __init__(self, *, max_events: int = 1024, max_segments: int = 128, max_buffer_chars: int = 32_000) -> None:
        for name, value in (("max events", max_events), ("max segments", max_segments), ("max buffer characters", max_buffer_chars)):
            require_integer(value, name, 1)
        self.max_events = max_events
        self.max_segments = max_segments
        self.max_buffer_chars = max_buffer_chars
        self.event_count = 0
        self._segments: dict[str, TranscriptSegment] = {}

    @staticmethod
    def _size(segment: TranscriptSegment) -> int:
        """Count retained text, alternatives and uncertain alternatives toward the buffer cap."""
        return (len(segment.text) + sum(len(item.text) for item in segment.alternatives)
                + sum(len(choice) for span in segment.uncertain_spans for choice in span.alternatives))

    def add(self, segment: TranscriptSegment) -> bool:
        """Accept an updated provider segment; ignore repeated or superseded partial events."""
        if not isinstance(segment, TranscriptSegment):
            raise OutputValidationError("Expected a typed transcript segment.")
        self.event_count += 1
        if self.event_count > self.max_events:
            raise OutputValidationError("Speech adapter exceeded its transcript event budget.")
        previous = self._segments.get(segment.result_id)
        if previous is not None and previous.is_final:
            if segment.is_final and segment != previous:
                raise OutputValidationError("Speech adapter changed an already-final transcript segment.")
            return False
        if previous == segment:
            return False
        if previous is None and len(self._segments) >= self.max_segments:
            raise OutputValidationError("Speech adapter exceeded its result ID budget.")
        size = sum(self._size(item) for key, item in self._segments.items() if key != segment.result_id) + self._size(segment)
        if size > self.max_buffer_chars:
            raise OutputValidationError("Speech adapter exceeded its transcript buffer budget.")
        self._segments[segment.result_id] = segment
        return True

    def final(self) -> Transcript:
        """Assemble final segments in timestamp order with source-relative uncertainty offsets."""
        finals = tuple(sorted((item for item in self._segments.values() if item.is_final),
                              key=lambda item: (item.start_ms, item.end_ms, item.result_id)))
        text = ""
        spans = []
        previous_end = 0
        for segment in finals:
            if segment.start_ms < previous_end:
                raise OutputValidationError("Final ASR segments overlap and their word order is ambiguous.")
            previous_end = segment.end_ms
            if not segment.text.strip():
                continue
            offset = len(text) + (1 if text else 0)
            text += (" " if text else "") + segment.text
            spans.extend(UncertainSpan(offset + span.start, offset + span.end, span.alternatives) for span in segment.uncertain_spans)
        try:
            return Transcript(text, finals, tuple(spans))
        except InputValidationError as exc:
            raise OutputValidationError("Assembled speech transcript exceeds its supported bounds.") from exc

    def clear(self) -> None:
        """Release buffered transcript text and all provider result records."""
        self._segments.clear()
        self.event_count = 0


def assemble_final(events: tuple[TranscriptSegment, ...]) -> Transcript:
    """Assemble a bounded recorded set of ASR events, ignoring partial-only hypotheses."""
    if type(events) is not tuple:
        raise InputValidationError("Expected a tuple of transcript events.")
    assembler = TranscriptAssembler()
    for event in events:
        assembler.add(event)
    return assembler.final()


def _math_signature(text: str, aliases: tuple[str, ...]) -> tuple:
    """Identify meaningful number, operator and entity differences without rewriting the question."""
    if not text.strip():
        return ((), (), ())
    normalized = normalize_label(text).replace("−", "-")
    parameter = extract_x(normalized)
    if parameter.explicit:
        numeric = (parameter.values, parameter.ambiguous)
    else:
        try:
            numeric = ((normalize_math_number(normalized.strip(" ?.!,")),), False)
        except PipelineError:
            # Keep numbers and arithmetic words outside x clauses as well.
            tokens = re.findall(r"[+-]?\d+(?:\.\d+)?|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|negative|minus|positive|plus|point|hundred|thousand)\b", normalized)
            values = []
            for token in tokens:
                try:
                    values.append(normalize_math_number(token))
                except PipelineError:
                    values.append(token)
            numeric = tuple(values)
    operators = tuple(re.findall(r"\b(?:squared|square|cubed|cube|equals?|greater|less|higher|lower|minimum|maximum|vertex|negative|minus|positive|plus|point)\b|[−+\-^²³=<>*/]", normalized))
    entities = tuple(sorted(alias for alias in set(aliases) if re.search(r"(?<!\w)" + re.escape(alias if len(alias) == 1 else alias.casefold()) + r"(?!\w)",
                                                                          text if len(alias) == 1 else normalized)))
    return numeric, operators, entities


def normalise_math_speech(transcript: Transcript, aliases: tuple[str, ...] = ()) -> MathSpeechResult:
    """Preserve the final utterance and clarify competing mathematical or entity interpretations."""
    if not isinstance(transcript, Transcript) or not transcript.text.strip():
        raise InputValidationError("Math speech requires a non-empty final transcript.")
    require_text_tuple(aliases, "speech aliases", unique=False)
    if len(aliases) > 128:
        raise InputValidationError("Speech alias glossary exceeds the supported bound.")
    expected = " ".join(segment.text for segment in transcript.segments if segment.text.strip())
    if transcript.text != expected:
        raise InputValidationError("Final transcript text does not match its segments.")
    original = transcript.text
    signature = _math_signature(original, aliases)

    def clarify_alternative(start: int, end: int, choices: tuple[str, ...]) -> str | None:
        for choice in choices:
            alternative = original[:start] + choice + original[end:]
            if _math_signature(alternative, aliases) != signature:
                prior = original[start:end].strip()[:120]
                candidate = choice.strip()[:120]
                return f"Did you say '{prior}' or '{candidate}'?"
        return None

    for span in transcript.uncertain_spans:
        issue = clarify_alternative(span.start, span.end, span.alternatives)
        if issue:
            return MathSpeechResult(original.strip(), issue)
        if not span.alternatives and any(_math_signature(original[span.start:span.end], aliases)):
            # An unresolved mathematically significant span needs confirmation even without alternatives.
            numeric, operators, entities = _math_signature(original[span.start:span.end], aliases)
            if numeric or operators or entities:
                return MathSpeechResult(original.strip(), f"Could you repeat '{original[span.start:span.end].strip()[:120]}'?")
    offset = 0
    for segment in transcript.segments:
        if not segment.text.strip():
            continue
        start = offset + (1 if offset else 0)
        end = start + len(segment.text)
        issue = clarify_alternative(start, end, tuple(item.text for item in segment.alternatives))
        if issue:
            return MathSpeechResult(original.strip(), issue)
        offset = end
    return MathSpeechResult(original.strip())
