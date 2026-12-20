"""Spoken reading script for a PDF lesson: what the voice should say for each block.

The extracted blocks are close to an OCR scan ("Name: _______________", axis tick numbers, symbol names), so reading
them literally is confusing. Gemini rewrites each page for listening, using the blocks and the verified facts in the
lesson's knowledge graph (the neuro-symbolic layer). It may only rephrase what is there: no new values.

Sent to Gemini: the page's block kinds, texts and descriptions, and graph facts of that lesson. No learner data.
The script is cached in the lesson record; a failure falls back to the blocks as extracted.
"""

from __future__ import annotations

import json
import os
import sqlite3
from contextlib import closing
from pathlib import Path

SCRIPT_VERSION = "read-1"
MAX_FACTS = 300

INSTRUCTION = """You prepare a worksheet page to be read aloud to a blind student by a text-to-speech voice.

Input: the page's blocks in reading order (id, kind, text as extracted from the PDF, description from image
analysis) and verified facts from the lesson's knowledge graph (equations, curves, values, relationships).

For every block write "say": exactly what the voice should say so the listener understands the page the way a
sighted student would.
- Read prose naturally. Never read layout characters. A run of underscores, dots or a box is a space to fill in:
  say what goes there, e.g. "Name: a blank line to write your name". Bullets, rules and decoration are not read.
- Read maths as spoken maths, e.g. "f of x equals x minus 2, all squared, minus 3". Never say symbol names such
  as "open parenthesis" or "caret".
- For a figure, graph or table, say in one to three sentences what it shows, using the graph facts: which curves
  or columns there are, key points, axis ranges and the trend.
- Axis tick numbers, axis letters and labels that belong to a figure are not read on their own: give them
  "say": "" and "part_of": the figure's block id, and fold anything useful into the figure's "say".
- Running headers, footers and page numbers: "say": "" unless they carry real content.
- Use only values present in the blocks or the facts. Never calculate new values or add explanations.
Return JSON {"blocks": [{"id": ..., "say": ..., "part_of": ...}]} with every input id exactly once, in order."""

EXPLAIN_INSTRUCTION = """You explain one page of a worksheet or textbook, out loud, to a blind student who cannot see it.

Input: the page's blocks in reading order (kind, text as extracted, description from image analysis) and verified
facts from the lesson's knowledge graph. Write what a good teacher sitting beside the student would say:
- Three to six short sentences of plain spoken English. No markdown, lists or symbols.
- Say what the page is about, then what each figure, diagram, table or equation shows and how they connect.
- Read maths as spoken maths. Mention fill-in spaces as blanks to write in, never as underscores.
- Use only what is on the page or in the facts. Do not invent values, and do not quiz the student."""

SUMMARY_INSTRUCTION = """You summarise a whole document, out loud, for a blind student who cannot see it.

Input: every page's blocks in order (kind, text, description). Write five to eight short sentences of plain spoken
English: the topic, then the main ideas in the order the document presents them, naming the most important
figures, tables or equations and which page they are on. No markdown, lists or symbols. Use only what is there."""

SCHEMA = {"type": "object", "properties": {"blocks": {"type": "array", "items": {"type": "object", "properties": {
    "id": {"type": "string"}, "say": {"type": "string"}, "part_of": {"type": "string"}},
    "required": ["id", "say"]}}}, "required": ["blocks"]}


def graph_facts(review_root: Path, lesson_id: str) -> list[str]:
    """Readable facts from the lesson's active graph revision: nodes with attributes and accepted edges."""
    path = review_root / lesson_id / "graph.sqlite"
    if not path.exists():
        return []
    with closing(sqlite3.connect(path)) as db:
        row = db.execute("SELECT revision FROM revisions WHERE lesson_id=? AND active=1 ORDER BY generation DESC LIMIT 1",
                         (lesson_id,)).fetchone()
        if not row:
            return []
        revision = row[0]
        names, facts = {}, []
        for node_id, kind, name, item_id, attributes in db.execute(
                "SELECT node_id, kind, name, item_id, attributes_json FROM nodes WHERE lesson_id=? AND revision=?",
                (lesson_id, revision)):
            names[node_id] = name
            if kind in ("document", "page"):
                continue
            detail = attributes if attributes and attributes not in ("{}", "null") else ""
            facts.append(f"{kind} '{name}'" + (f" (block {item_id})" if item_id else "") + (f": {detail[:300]}" if detail else ""))
        for subject, predicate, obj, literal in db.execute(
                "SELECT subject_id, predicate, object_id, literal_json FROM edges WHERE lesson_id=? AND revision=? "
                "AND status='accepted' AND polarity=1", (lesson_id, revision)):
            target = names.get(obj) if obj else literal
            facts.append(f"{names.get(subject, subject)} {predicate} {target}")
    return facts[:MAX_FACTS]


def page_request(page: dict, facts: list[str]) -> str:
    blocks = [{"id": b["id"], "kind": b.get("kind"), "text": b.get("text"), "description": b.get("description")}
              for b in page["blocks"]]
    return json.dumps({"page": page["page"], "blocks": blocks, "graph_facts": facts}, ensure_ascii=False)


def validate(page: dict, payload: object) -> dict[str, dict]:
    """Keep only well-formed entries for ids on this page; anything missing falls back to the extracted text."""
    ids = {b["id"] for b in page["blocks"]}
    result = {}
    for entry in (payload or {}).get("blocks", []) if isinstance(payload, dict) else []:
        if not isinstance(entry, dict) or entry.get("id") not in ids or not isinstance(entry.get("say"), str):
            continue
        part_of = entry.get("part_of") if entry.get("part_of") in ids else None
        result[entry["id"]] = {"say": " ".join(entry["say"].split())[:1200], **({"part_of": part_of} if part_of else {})}
    return result


class GeminiScriptWriter:
    """One schema-constrained Gemini call per page."""

    def __init__(self, model: str | None = None, client: object | None = None) -> None:
        self.model = (model or os.getenv("DRISHTIAI_PDF_MODEL") or os.getenv("DRISHTIAI_INTENT_MODEL") or "").strip()
        if client is None:
            from google import genai
            from pipeline.adapters.credentials import require_secret
            client = genai.Client(api_key=require_secret("GEMINI_API_KEY"), http_options={"timeout": 60_000})
        self.client = client

    def page(self, page: dict, facts: list[str]) -> dict[str, dict]:
        response = self.client.models.generate_content(model=self.model, contents=page_request(page, facts), config={
            "system_instruction": INSTRUCTION, "response_mime_type": "application/json",
            "response_json_schema": SCHEMA, "temperature": 0, "max_output_tokens": 8192})
        return validate(page, json.loads(response.text or "{}"))

    def _text(self, instruction: str, payload: dict) -> str:
        response = self.client.models.generate_content(model=self.model, contents=json.dumps(payload, ensure_ascii=False),
                                                       config={"system_instruction": instruction, "temperature": 0.2,
                                                               "max_output_tokens": 4096})
        return " ".join((response.text or "").split())

    def explain(self, page: dict, facts: list[str]) -> str:
        """A spoken explanation of one page, from its blocks and the graph facts."""
        return self._text(EXPLAIN_INSTRUCTION, {**page_text(page), "graph_facts": facts})

    def summarise(self, pages: list[dict]) -> str:
        """A spoken summary of the whole document, bounded to about 60 000 characters of input."""
        payload, size = [], 0
        for page in pages:
            entry = page_text(page)
            size += len(json.dumps(entry))
            if size > 60_000:
                break
            payload.append(entry)
        return self._text(SUMMARY_INSTRUCTION, {"pages": payload})


def page_text(page: dict, limit: int = 1500) -> dict:
    blocks = [{"kind": b.get("kind"), "text": (b.get("text") or "")[:400], "description": (b.get("description") or "")[:600]}
              for b in page["blocks"]]
    return {"page": page["page"], "blocks": blocks}


def fallback_explanation(page: dict) -> str:
    """Without a provider: the page's own words and descriptions, in order."""
    parts = [b.get("description") or b.get("text") or "" for b in page["blocks"]]
    return " ".join(p for p in parts if p.strip())[:1500]


def build_script(lesson: dict, facts: list[str], writer) -> dict:
    """Script for every page; a page whose call fails keeps no entries (the player reads the extracted text)."""
    blocks, failed = {}, []
    for page in lesson.get("pages", []):
        try:
            blocks.update(writer.page(page, facts))
        except Exception:  # provider or JSON failure on one page must not lose the others
            failed.append(page["page"])
    return {"version": SCRIPT_VERSION, "blocks": blocks, "failed_pages": failed}
