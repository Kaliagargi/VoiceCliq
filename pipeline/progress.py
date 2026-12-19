"""Progress callbacks and diagnostics that avoid carrying learner or source content."""

import logging
import re

from .errors import ConfigurationError, OutputValidationError
from .ports import ProgressCallback

logger = logging.getLogger("pipeline.progress")


class StageReporter:
    """Emit a validated stage identifier to the caller and structured logger."""

    def __init__(self, callback: ProgressCallback | None = None) -> None:
        """Save an optional application callback, rejecting non-callable values."""
        if callback is not None and not callable(callback):
            raise ConfigurationError("Progress callback must be callable.")
        self.callback = callback

    def __call__(self, stage: str) -> None:
        """Publish a machine-readable stage name without source or question text."""
        if not isinstance(stage, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,63}", stage):
            raise OutputValidationError("Invalid progress stage identifier.")
        logger.info("pipeline_stage", extra={"pipeline_stage": stage})
        if self.callback is not None:
            self.callback(stage)
