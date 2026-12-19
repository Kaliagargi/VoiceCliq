"""All prepared inference lives here. Replace one port at a time."""
import json
from pathlib import Path
from typing import Protocol

ROOT = Path(__file__).resolve().parents[1]
DEMO_ID = "OU3XJsNX6HI"


class Provider(Protocol):
    mode: str
    def observe(self, key: str) -> list[dict]: ...
    def describe(self, observation: dict) -> dict: ...
    def inspect_page(self, data: bytes, page: dict) -> list[dict]: ...
    def tutor(self, lesson: dict, item: dict, question: str) -> str | None: ...
    def practice(self, lesson: dict, item: dict) -> tuple[str, str] | None: ...


def fixture(name):
    return json.loads((ROOT / "contracts" / (name + ".json")).read_text(encoding="utf8"))


class Prepared:
    mode = "prepared"

    def observe(self, key):
        if key != DEMO_ID:
            return []
        return [
            {"id":"table","ms":15000,"topic":"table"},
            {"id":"plot","ms":120000,"topic":"plot"},
            {"id":"draw","ms":165000,"topic":"shape"},
            {"id":"features","ms":210000,"topic":"vertex"},
        ]

    def describe(self, observation):
        topic = observation["topic"]
        if topic == "table":
            return {"decision":"skip","reason":"Illustrative suppression of a redundant cue"}
        descriptions = {
            "plot":"For x from zero to four, the heights are one, negative two, negative three, negative two and one.",
            "shape":"The curve falls toward x equals two, then rises symmetrically.",
            "vertex":"The minimum is at two, negative three. The vertical symmetry line is x equals two."
        }
        return {"decision":"on_demand","description":descriptions[topic],
                "evidence":"Calculated from the title equation. Chapter time from the publisher.",
                "visual":fixture("youtube")["visuals"][0]}

    def inspect_page(self, data, page):
        if data != (ROOT / "examples/curves.pdf").read_bytes():
            return []
        blocks = []
        for v in fixture("pdf")["visuals"]:
            a = v["coefficients"]["a"]
            desc = ("Solid curve f rises one unit" if a == 1 else "Dashed curve g rises five units")
            blocks.append({"id":f"p1_curve_{a}","kind":"figure","visual":v,
                           "description":desc+" when moving from x equals two to three.",
                           "evidence":"Practice sheet, page 1, plotted equations"})
        return blocks

    def tutor(self, lesson, item, question):
        q = question.lower().strip(" ?.!")
        if not item.get("visual_id"):
            return None
        if q in {"what is the vertex","where is the minimum","vertex","minimum"}:
            return "At x equals two, the lowest y value is negative three."
        if q in {"describe","describe this","what changed"}:
            return item["description"]
        if q in {"what is the axis of symmetry","symmetry"}:
            return "The vertical line x equals two."
        return None

    def practice(self, lesson, item):
        if item.get("visual_id"):
            return ("At which x coordinate does this curve reach its minimum?", "2")
        return None


def get_provider() -> Provider:
    return Prepared()
