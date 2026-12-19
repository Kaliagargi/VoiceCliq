"""Public interface for the VoiceClicq AI worker."""
from pathlib import Path
from uuid import uuid4
from .providers import get_provider, Provider
from .sources import video_id, LIMIT
from .worker import run, items


class Pipeline:
    def __init__(self, provider: Provider | None = None, progress=None):
        self.provider = provider if provider is not None else get_provider()
        self.progress = progress or (lambda name: None)

    def youtube(self, url: str):
        return run(uuid4().hex, "youtube", video_id(url), self.provider, self.progress)

    def pdf(self, source: str | Path | bytes):
        if isinstance(source, bytes):
            data = source
        else:
            with Path(source).open("rb") as stream:
                data = stream.read(LIMIT + 1)
        return run(uuid4().hex, "pdf", data, self.provider, self.progress)

    @staticmethod
    def _resolve(lesson, item_id):
        item = next((i for i in items(lesson) if i["id"] == item_id), None)
        if item is None:
            raise ValueError("Unknown lesson item")
        if lesson["source_type"] == "youtube":
            return item, {"time_ms": item["observed_ms"]}
        page = next(p["page"] for p in lesson["pages"] if item in p["blocks"])
        return item, {"page": page, "block_id": item_id}

    def ask(self, lesson, item_id, question):
        item, location = self._resolve(lesson, item_id)
        answer = self.provider.tutor(lesson, item, question)
        return {"answer": answer, "uncertain": not answer,
                "citations": [location] if answer else []}

    def practice(self, lesson, item_id):
        item, location = self._resolve(lesson, item_id)
        pair = self.provider.practice(lesson, item)
        if pair is None:
            return None
        prompt, key = pair
        return {"prompt": prompt, "answer_key": key, "citation": location}
