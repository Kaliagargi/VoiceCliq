import json
import unittest
from pipeline import Pipeline
from pipeline.providers import ROOT, Prepared, DEMO_ID

url = "https://youtu.be/" + DEMO_ID
sheet = ROOT / "examples/curves.pdf"


class WorkerTests(unittest.TestCase):
    def test_contracts(self):
        for kind, source in [("youtube", url), ("pdf", sheet)]:
            actual = getattr(Pipeline(), kind)(source)
            expected = json.loads((ROOT / f"contracts/runtime_{kind}.json").read_text())
            actual["lesson_id"] = expected["lesson_id"]
            self.assertEqual(actual, expected)

    def test_video(self):
        events = []
        worker = Pipeline(progress=events.append)
        lesson = worker.youtube(url + "?t=23")
        self.assertEqual(events[-1], "validate_lesson")
        self.assertEqual(worker.ask(lesson, "plot", "vertex")["citations"], [{"time_ms":120000}])
        self.assertTrue(worker.ask(lesson, "plot", "who?")["uncertain"])
        with self.assertRaises(ValueError):
            worker.practice(lesson, "missing")

    def test_pdf(self):
        worker = Pipeline()
        lesson = worker.pdf(sheet.read_bytes())
        self.assertEqual(worker.practice(lesson, "p1_curve_1")["answer_key"], "2")
        self.assertIsNone(worker.practice(lesson, "p1_text"))

    def test_unknown_sources(self):
        self.assertFalse(Pipeline().youtube("https://youtu.be/abcdefghijk")["moments"])
        lesson = Pipeline().pdf(sheet.read_bytes()+b"\n")
        self.assertFalse(lesson["visuals"])
        self.assertIn("shared minimum", lesson["pages"][0]["blocks"][0]["text"])

    def test_invalid(self):
        with self.assertRaises(ValueError):
            Pipeline().pdf(b"%PDF-broken")
        with self.assertRaises(ValueError):
            Pipeline().youtube("https://youtube.com.fake/watch?v="+DEMO_ID)

    def test_swap(self):
        class Replacement(Prepared):
            mode = "test"
            def observe(self, key):
                return [{"id":"custom","ms":600}]
            def describe(self, obs):
                return {"decision":"on_demand","description":"Example"}
        lesson = Pipeline(Replacement()).youtube(url)
        self.assertEqual(lesson["moments"][0]["description"], "Example")
