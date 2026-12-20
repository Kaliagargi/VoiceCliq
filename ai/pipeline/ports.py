"""Interchangeable live provider interfaces; implementations are injected by callers."""

from __future__ import annotations

from collections.abc import AsyncIterable, AsyncIterator, Callable
from dataclasses import dataclass
from decimal import Decimal
from typing import TYPE_CHECKING, Protocol

from .config import PipelineConfig
from .contracts import Answer, AudioSpec, Evidence, Focus, Lesson, RequestContext, TurnMemory, require_text
from .errors import ConfigurationError

if TYPE_CHECKING:
    from .graph.search import RetrievalConstraints
    from .learning.contracts import (AttemptResult, ConceptSelection, ExplanationStyle, Feedback,
                                     LearningProgress, PairedComparison, PairedRetrieval, PracticeItem, SourcePair)
    from .voice.contracts import Transcript

ProgressCallback = Callable[[str], None]


@dataclass(frozen=True, slots=True)
class SourceRequest:
    """Configuration and authorised scope for a single new source analysis."""

    lesson_id: str
    context: RequestContext
    config: PipelineConfig

    def __post_init__(self) -> None:
        """Ensure the request has an ID and explicit live configuration and identity."""
        require_text(self.lesson_id, "lesson_id")
        if not isinstance(self.context, RequestContext) or not isinstance(self.config, PipelineConfig) or self.config.mode != "live":
            raise ConfigurationError("Source analysis requires live configuration and a RequestContext.")


class PdfAnalysisPort(Protocol):
    """Analyse an authorised PDF and return its published lesson manifest."""

    def analyze_pdf(self, data: bytes, request: SourceRequest, progress: ProgressCallback) -> Lesson: ...


class VideoAnalysisPort(Protocol):
    """Analyse a supported YouTube ID and return its published lesson manifest."""

    def analyze_video(self, video_id: str, request: SourceRequest, progress: ProgressCallback) -> Lesson: ...


class VisualAnalysisPort(Protocol):
    """Propose source-grounded visual evidence for an authorised crop."""

    def inspect_visual(self, crop_ref: str, context: RequestContext, config: PipelineConfig) -> tuple[Evidence, ...]: ...


class RetrievalPort(Protocol):
    """Retrieve evidence scoped to the authorised, pinned learner focus."""

    def retrieve(self, focus: Focus, query: str, context: RequestContext) -> tuple[Evidence, ...]: ...


class EvidenceAccessPort(Protocol):
    """Read authorised immutable source references for a pinned graph revision."""

    def get_evidence(self, lesson_id: str, revision: str, evidence_ids: tuple[str, ...],
                     context: RequestContext) -> tuple[Evidence, ...]: ...


class IntentPort(Protocol):
    """Propose structured intent data; the reasoning layer will validate its schema."""

    def parse_intent(self, text: str, glossary: tuple[str, ...], memory: TurnMemory | None,
                     context: RequestContext, config: PipelineConfig) -> tuple[dict, ...]: ...


class ReasoningPort(Protocol):
    """Resolve a final typed question through the checked evidence-backed reasoning engine."""

    def ask_detailed(self, focus: Focus, text: str, session_id: str, turn_id: str,
                     context: RequestContext) -> Answer: ...


class VoiceReasoningPort(ReasoningPort, Protocol):
    """Reasoner with pre-capture focus authorization and cancellation reservation."""

    def prepare_focus(self, focus: Focus, context: RequestContext) -> tuple[str, ...]: ...

    def cancel_turn(self, context: RequestContext, session_id: str, turn_id: str,
                    *, focus: Focus | None = None) -> bool: ...


class SpeechRecognitionPort(Protocol):
    """Yield partial/final transcript data for the agreed raw PCM stream."""

    def transcribe_stream(self, frames: AsyncIterable[bytes], spec: AudioSpec,
                          glossary: tuple[str, ...], context: RequestContext,
                          config: PipelineConfig) -> AsyncIterator[dict]: ...


class SpeechSynthesisPort(Protocol):
    """Yield optional generated speech bytes for already grounded spoken text."""

    def synthesise(self, text: str, voice: str, context: RequestContext,
                   config: PipelineConfig) -> AsyncIterator[bytes]: ...


class LearningPort(Protocol):
    """Scoped private-rubric learning and explicitly paired source operations."""

    def select_concept(self, focus: Focus, context: RequestContext, learner_choice: str | None = None) -> ConceptSelection: ...

    def create_practice(self, focus: Focus, context: RequestContext, *, learner_choice: str | None = None,
                        seed: int = 0, tolerance: Decimal = Decimal(0)) -> PracticeItem: ...

    def grade_attempt(self, item_id: str, version: str, response: str | Transcript, context: RequestContext,
                      *, attempt_id: str | None = None) -> AttemptResult: ...

    def explain_feedback(self, attempt_id: str, context: RequestContext) -> Feedback: ...

    def get_progress(self, concept: ConceptSelection, context: RequestContext) -> LearningProgress: ...

    def set_explanation_style(self, style: ExplanationStyle, context: RequestContext) -> None: ...

    def pair_sources(self, pdf: Focus, video: Focus, context: RequestContext) -> SourcePair: ...

    def unpair_sources(self, pair_id: str, context: RequestContext) -> None: ...

    def compare_pair(self, pair_id: str, context: RequestContext, *, x: Decimal | None = None) -> PairedComparison: ...

    def retrieve_pair(self, pair_id: str, query: str, context: RequestContext,
                      constraints: RetrievalConstraints) -> PairedRetrieval: ...


@dataclass(frozen=True, slots=True)
class LivePorts:
    """Required source adapters plus optional ports reserved for later phases."""

    pdf: PdfAnalysisPort
    video: VideoAnalysisPort
    visual: VisualAnalysisPort | None = None
    retrieval: RetrievalPort | None = None
    intent: IntentPort | None = None
    speech: SpeechRecognitionPort | None = None
    synthesis: SpeechSynthesisPort | None = None
    evidence: EvidenceAccessPort | None = None
    reasoning: ReasoningPort | None = None
    learning: LearningPort | None = None

    def __post_init__(self) -> None:
        """Fail at construction when required or explicitly supplied ports are invalid."""
        ports = (
            (self.pdf, "analyze_pdf", True), (self.video, "analyze_video", True),
            (self.visual, "inspect_visual", False), (self.retrieval, "retrieve", False),
            (self.intent, "parse_intent", False), (self.speech, "transcribe_stream", False),
            (self.synthesis, "synthesise", False), (self.evidence, "get_evidence", False),
            (self.reasoning, "ask_detailed", False),
            *((self.learning, method, False) for method in (
                "select_concept", "create_practice", "grade_attempt", "explain_feedback", "get_progress",
                "set_explanation_style", "pair_sources", "unpair_sources", "compare_pair", "retrieve_pair")),
        )
        for port, method, required in ports:
            if port is None and not required:
                continue
            if not callable(getattr(port, method, None)):
                raise ConfigurationError(f"Live dependency must implement {method}.")
