"""Public interface for the DrishtiAI worker."""
from os import PathLike
from collections.abc import Mapping
from uuid import uuid4
from .config import PipelineConfig
from .contracts import Evidence, RequestContext, require_integer, require_text, require_text_tuple
from .errors import ConfigurationError, FeatureUnavailableError, InputValidationError, OutputValidationError
from .ports import LivePorts, ProgressCallback, SourceRequest
from .progress import StageReporter
from .providers import get_provider, Provider
from .sources import video_id, read_pdf_source
from .worker import run, run_live, items


class Pipeline:
    def __init__(self, provider: Provider | None = None, progress: ProgressCallback | None = None, *,
                 config: PipelineConfig | None = None, context: RequestContext | None = None,
                 ports: LivePorts | None = None) -> None:
        """Configure prepared execution by default or an explicit injected live pipeline."""
        self.config = PipelineConfig() if config is None else config
        if not isinstance(self.config, PipelineConfig):
            raise ConfigurationError("Expected a PipelineConfig.")
        self.progress = StageReporter(progress)
        self.context = context
        self.ports = ports
        if self.config.mode == "live":
            if provider is not None or not isinstance(context, RequestContext) or not isinstance(ports, LivePorts):
                raise ConfigurationError("Live mode requires a RequestContext and LivePorts instead of a prepared provider.")
            self.provider = None
        else:
            if context is not None or ports is not None:
                raise ConfigurationError("Live dependencies require explicit live mode.")
            self.provider = provider if provider is not None else get_provider()
            mode = getattr(self.provider, "mode", None)
            if not isinstance(mode, str) or not mode.strip():
                raise ConfigurationError("Prepared provider must declare a valid mode.")
            if mode == "live":
                raise ConfigurationError("Use Pipeline.live with typed live adapters.")
            for method in ("observe", "describe", "inspect_page", "tutor", "practice"):
                if not callable(getattr(self.provider, method, None)):
                    raise ConfigurationError(f"Prepared provider must implement {method}.")

    @classmethod
    def live(cls, config: PipelineConfig, context: RequestContext, ports: LivePorts,
             progress: ProgressCallback | None = None) -> "Pipeline":
        """Construct live execution explicitly, failing on invalid or missing dependencies."""
        if not isinstance(config, PipelineConfig) or config.mode != "live":
            raise ConfigurationError("Pipeline.live requires configuration with mode='live'.")
        return cls(progress=progress, config=config, context=context, ports=ports)

    def youtube(self, url: str) -> dict:
        """Process an HTTPS YouTube link through the configured execution mode."""
        key = video_id(url)
        uid = uuid4().hex
        if self.ports is not None:
            return run_live("youtube", key, SourceRequest(uid, self.context, self.config), self.ports, self.progress)
        return run(uid, "youtube", key, self.provider, self.progress)

    def pdf(self, source: str | PathLike[str] | bytes) -> dict:
        """Validate a bounded PDF source and dispatch through the selected mode."""
        data = read_pdf_source(source, self.config.max_pdf_bytes)
        if self.ports is not None:
            return run_live("pdf", data, SourceRequest(uuid4().hex, self.context, self.config), self.ports, self.progress)
        return run(uuid4().hex, "pdf", data, self.provider, self.progress, config=self.config)

    def get_evidence(self, lesson_id: str, revision: str, evidence_ids: tuple[str, ...]) -> tuple[Evidence, ...]:
        """Read typed evidence through the configured live graph boundary within authorised scope."""
        require_text(lesson_id, "lesson_id")
        require_text(revision, "revision")
        require_text_tuple(evidence_ids, "evidence IDs")
        if self.ports is None or self.context is None:
            raise FeatureUnavailableError("Evidence access requires an explicit live pipeline and graph adapter.")
        self.context.require_lesson(lesson_id, self.context.owner_scope)
        if self.ports.evidence is None:
            raise FeatureUnavailableError("Live evidence access has no configured graph adapter.")
        result = self.ports.evidence.get_evidence(lesson_id, revision, evidence_ids, self.context)
        if (type(result) is not tuple or any(not isinstance(item, Evidence) or item.source_revision != revision
                                             or item.extraction_method == "prepared_fixture" for item in result)
                or tuple(item.id for item in result) != evidence_ids):
            raise OutputValidationError("Evidence adapter returned mismatched or prepared-only records.")
        return result

    @staticmethod
    def _resolve(lesson: Mapping, item_id: str) -> tuple[dict, dict]:
        """Resolve exactly one prepared item and validate its physical location."""
        require_text(item_id, "item_id")
        if not isinstance(lesson, Mapping):
            raise InputValidationError("Expected a lesson mapping.")
        if lesson.get("mode") == "live" or lesson.get("schema_version") == "2.1":
            raise InputValidationError("Use a live pipeline for a live lesson.")
        if lesson.get("source_type") not in ("pdf", "youtube"):
            raise InputValidationError("Unsupported lesson source type.")
        try:
            matches = [item for item in items(lesson) if item["id"] == item_id]
            if len(matches) != 1:
                raise InputValidationError("Unknown or ambiguous lesson item.")
            item = matches[0]
            if not isinstance(item, dict):
                raise InputValidationError("Lesson item must be an object.")
            if lesson["source_type"] == "youtube":
                require_integer(item.get("observed_ms"), "observed_ms")
                return item, {"time_ms": item["observed_ms"]}
            page = next(p["page"] for p in lesson["pages"] if item in p["blocks"])
            require_integer(page, "page", 1)
            return item, {"page": page, "block_id": item_id}
        except (KeyError, TypeError, StopIteration) as exc:
            raise InputValidationError("Invalid lesson selection structure.") from exc

    def ask(self, lesson: Mapping, item_id: str, question: str) -> dict:
        """Return the legacy answer contract after checking inputs and tutor output."""
        if not isinstance(question, str):
            raise InputValidationError("Question must be a string.")
        if not isinstance(lesson, Mapping):
            raise InputValidationError("Expected a lesson mapping.")
        if self.ports is not None:
            self.context.require_lesson(lesson.get("lesson_id"), lesson.get("owner_scope"))
            raise FeatureUnavailableError("Live question reasoning is scheduled for Phase 3.")
        item, location = self._resolve(lesson, item_id)
        answer = self.provider.tutor(lesson, item, question)
        if answer is not None and not isinstance(answer, str):
            raise OutputValidationError("Prepared tutor must return a string or None.")
        return {"answer": answer, "uncertain": not answer,
                "citations": [location] if answer else []}

    def practice(self, lesson: Mapping, item_id: str) -> dict | None:
        """Return a prepared prompt and private answer key with a valid citation."""
        if not isinstance(lesson, Mapping):
            raise InputValidationError("Expected a lesson mapping.")
        if self.ports is not None:
            self.context.require_lesson(lesson.get("lesson_id"), lesson.get("owner_scope"))
            raise FeatureUnavailableError("Live practice generation is scheduled for Phase 7.")
        item, location = self._resolve(lesson, item_id)
        pair = self.provider.practice(lesson, item)
        if pair is None:
            return None
        if not isinstance(pair, (tuple, list)) or len(pair) != 2 or any(not isinstance(value, str) or not value.strip() for value in pair):
            raise OutputValidationError("Prepared practice must return a prompt and answer key or None.")
        prompt, key = pair
        return {"prompt": prompt, "answer_key": key, "citation": location}
