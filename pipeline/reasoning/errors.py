"""Typed failures within evidence reasoning and plan execution."""

from ..errors import PipelineError


class ReasoningError(PipelineError):
    """A recoverable reasoning failure."""


class InsufficientEvidenceError(ReasoningError):
    """Required facts, conditions or compatible units are unavailable."""


class PlanValidationError(ReasoningError):
    """A candidate symbolic plan violates the operation or resource contract."""


class AmbiguousIntentError(ReasoningError):
    """A question admits multiple supported meanings."""
