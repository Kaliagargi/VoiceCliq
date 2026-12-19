"""Errors crossing the Python pipeline boundary."""


class PipelineError(ValueError):
    """A recoverable pipeline error, compatible with existing ValueError callers."""


class ConfigurationError(PipelineError):
    """Invalid configuration or required dependency missing."""


class InputValidationError(PipelineError):
    """The caller supplied invalid input."""


class OutputValidationError(PipelineError):
    """A source or provider returned invalid pipeline data."""


class AccessDeniedError(PipelineError):
    """The requested lesson is outside the caller's allowed scope."""


class ProviderError(PipelineError):
    """A provider failed during an operation."""


class ProviderTimeoutError(ProviderError):
    """A provider reported that its configured deadline was exceeded."""


class FeatureUnavailableError(PipelineError):
    """A requested capability has no configured implementation."""
