import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from fastapi.testclient import TestClient
from server import app, identity


class Lessons(unittest.TestCase):
    def setUp(self):
        mode = patch("live_bridge.MODE", "prepared")
        mode.start()
        self.addCleanup(mode.stop)
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = patch.dict(os.environ, LESSON_DB=tmp.name + "/test.sqlite", LESSON_REVIEW="teacher")
        env.start()
        self.addCleanup(env.stop)
        self.user = {"role":"learner", "userId":"student"}
        app.dependency_overrides[identity] = lambda: self.user
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)

    def test_pdf(self):
        files = {"file": ("curves.pdf", Path("examples/curves.pdf").read_bytes(), "application/pdf")}
        upload = lambda: self.client.post("/lessons", files=files).json()["id"]
        key = upload()
        self.assertEqual(key, upload())
        path = "/lessons/" + key
        self.assertEqual(self.client.get(path).status_code, 403)
        self.assertEqual(self.client.post(path+"/approve").status_code, 403)
        self.user = {"role":"educator", "userId":"teacher"}
        self.assertTrue(self.client.get(path).json()["pages"])
        self.client.post(path+"/approve").raise_for_status()
        self.user = {"role":"learner", "userId":"student"}
        self.assertEqual(self.client.get(path+"/pdf").content, files["file"][1])
        image = self.client.get(path+"/pages/1")
        self.assertEqual((image.status_code, image.content[:8]), (200, b"\x89PNG\r\n\x1a\n"))
        self.assertEqual(self.client.get(path+"/pages/99").status_code, 404)
        self.user["userId"] = "stranger"
        self.assertEqual(self.client.get(path).status_code, 404)
        self.user["userId"] = "student"
        ask = lambda **kw: self.client.post(path+"/tutor", json=dict(item="p1_curve_1", **kw)).json()
        self.assertNotIn("answer_key", ask())
        self.assertTrue(ask(answer="two")["correct"])
        self.assertTrue(ask(question="minimum")["citations"])
        self.assertEqual(self.client.post("/lessons", files={"file":("bad.pdf", b"bad")}).status_code,422)

    def test_video(self):
        path = "/lessons/" + self.client.post("/lessons", data={"url":"https://youtu.be/OU3XJsNX6HI"}).json()["id"]
        self.user = {"role":"educator","userId":"teacher"}
        self.client.post(path+"/approve").raise_for_status()
        self.user = {"role":"learner","userId":"student"}
        self.assertFalse(self.client.get(path).json()["moments"])
        moments = self.client.get(path+"?ms=120000").json()["moments"]
        self.assertEqual(len(moments),1)
        self.assertEqual(self.client.post(path+"/tutor", json={"item":moments[0]["id"],"question":"minimum"}).status_code,422)

    def test_reading_script_is_written_once_and_cached(self):
        import server
        files = {"file": ("curves.pdf", Path("examples/curves.pdf").read_bytes(), "application/pdf")}
        with patch.dict(os.environ, LESSON_REVIEW="auto"):
            path = "/lessons/" + self.client.post("/lessons", files=files).json()["id"]
            self.assertEqual(self.client.get(path+"/script").json()["blocks"], {})  # prepared demo: no provider
            calls = []

            class Writer:
                def page(self, page, facts):
                    calls.append(page["page"])
                    first = page["blocks"][0]["id"]
                    return {first: {"say": "Name: a blank line to write your name"}}

            stored = self.client.get(path).json()
            with patch("server.script_writer", Writer):
                original = server.read
                with patch("server.read", lambda *a, **k: {**original(*a, **k), "mode": "live"}):
                    first = self.client.get(path+"/script").json()
                    second = self.client.get(path+"/script").json()
            block = stored["pages"][0]["blocks"][0]["id"]
            self.assertEqual(first["blocks"][block]["say"], "Name: a blank line to write your name")
            self.assertEqual(first, second)
            self.assertEqual(calls, [page["page"] for page in stored["pages"]])  # one call per page, then cached

    def test_script_validation_keeps_only_known_blocks(self):
        import lesson_script
        page = {"page": 1, "blocks": [{"id": "a"}, {"id": "b"}]}
        result = lesson_script.validate(page, {"blocks": [
            {"id": "a", "say": "  Graph   of f  ", "part_of": "zzz"}, {"id": "b", "say": "", "part_of": "a"},
            {"id": "x", "say": "invented"}, {"id": "a"}]})
        self.assertEqual(result, {"a": {"say": "Graph of f"}, "b": {"say": "", "part_of": "a"}})
        self.assertEqual(lesson_script.validate(page, "nonsense"), {})

    def test_transcribe_spoken_question(self):
        import io, wave
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as clip:
            clip.setnchannels(1); clip.setsampwidth(2); clip.setframerate(16000)
            clip.writeframes(b"\x00\x00" * 16000)
        wav = buffer.getvalue()
        with patch("speech_input.whisper_text", return_value="where is the minimum") as whisper:
            result = self.client.post("/lessons/transcribe", files={"audio": ("q.wav", wav, "audio/wav")}).json()
        self.assertEqual(result, {"text": "where is the minimum", "engine": "whisper"})
        self.assertEqual(len(whisper.call_args[0][0]), 32000)  # PCM handed over without the header
        with patch("speech_input.whisper_text", side_effect=ImportError), \
             patch("speech_input.gemini_text", return_value="and at two") as gemini:
            result = self.client.post("/lessons/transcribe", files={"audio": ("q.wav", wav, "audio/wav")}).json()
        self.assertEqual(result, {"text": "and at two", "engine": "gemini"})
        self.assertEqual(gemini.call_args[0][0], wav)
        bad = self.client.post("/lessons/transcribe", files={"audio": ("q.wav", b"nope", "audio/wav")})
        self.assertEqual(bad.status_code, 422)
        self.assertIn("WAV", bad.json()["detail"])

    def test_analysis_progress_is_reported_to_its_owner_only(self):
        import live_bridge
        self.assertEqual(self.client.get("/lessons/progress/job-1").json(), {})
        live_bridge.begin("job-1", "student")
        try:
            live_bridge.report("observe_window"); live_bridge.report("observe_window")
            self.assertEqual(self.client.get("/lessons/progress/job-1").json(), {"stage": "observe_window", "count": 2})
            live_bridge.report("estimate_gaps")
            self.assertEqual(self.client.get("/lessons/progress/job-1").json(), {"stage": "estimate_gaps", "count": 1})
            self.user = {"role": "learner", "userId": "someone-else"}
            self.assertEqual(self.client.get("/lessons/progress/job-1").json(), {})
        finally:
            live_bridge.end("job-1")
        self.user = {"role": "learner", "userId": "student"}
        self.assertEqual(self.client.get("/lessons/progress/job-1").json(), {})
        files = {"file": ("curves.pdf", Path("examples/curves.pdf").read_bytes(), "application/pdf")}
        self.assertEqual(self.client.post("/lessons", files=files, data={"job": "job-2"}).status_code, 200)
        self.assertNotIn("job-2", live_bridge.PROGRESS)  # cleared once the lesson is ready

    def test_page_explanation_and_summary_are_written_once(self):
        import server
        files = {"file": ("curves.pdf", Path("examples/curves.pdf").read_bytes(), "application/pdf")}
        calls = []

        class Writer:
            def explain(self, page, facts):
                calls.append(("explain", page["page"]))
                return "This page compares two curves."

            def summarise(self, pages):
                calls.append(("summary", len(pages)))
                return "A worksheet about two parabolas."

        with patch.dict(os.environ, LESSON_REVIEW="auto"):
            path = "/lessons/" + self.client.post("/lessons", files=files).json()["id"]
            self.assertTrue(self.client.get(path+"/explain/1").json()["text"])  # prepared demo: the page's own words
            self.assertEqual(self.client.get(path+"/explain/9").status_code, 404)
            original = server.read
            with patch("server.script_writer", Writer), \
                 patch("server.read", lambda *a, **k: {**original(*a, **k), "mode": "live"}):
                for _ in range(2):
                    self.assertEqual(self.client.get(path+"/explain/1").json(), {"page": 1, "text": "This page compares two curves."})
                    self.assertEqual(self.client.get(path+"/summary").json(), {"text": "A worksheet about two parabolas."})
        self.assertEqual(calls, [("explain", 1), ("summary", 1)])  # cached after the first request

    def test_short_pauses_are_kept_for_narration(self):
        import live_bridge
        from pipeline.live.video import schedule_gap
        from pipeline.live.video_records import EstimatedGap
        short = EstimatedGap(10_000, 11_200, "music", "Title slide")
        self.assertIsNotNone(schedule_gap(short, short.on_screen, live_bridge.GAP_POLICY))
        self.assertIsNone(schedule_gap(EstimatedGap(10_000, 10_900, "music", "x"), "x", live_bridge.GAP_POLICY))

    def test_gap_narration_setting(self):
        import live_bridge
        for value, expected in (("", True), ("on", True), ("off", False), ("0", False)):
            with patch.dict(os.environ, DRISHTIAI_GAP_NARRATION=value):
                self.assertEqual(live_bridge.gap_narration(), expected if value else True)

    def test_auto_review_publishes_prepared_pdf(self):
        with patch.dict(os.environ, LESSON_REVIEW="auto"):
            files = {"file": ("curves.pdf", Path("examples/curves.pdf").read_bytes(), "application/pdf")}
            path = "/lessons/" + self.client.post("/lessons", files=files).json()["id"]
            lesson = self.client.get(path).json()
            self.assertTrue(lesson["approved"])
            self.assertTrue(lesson["pages"])
            self.assertTrue(self.client.post(path+"/tutor", json=dict(item="p1_curve_1", answer="two")).json()["correct"])
            self.assertEqual(self.client.get("/lessons").json()[0]["approved"], True)

    def test_auto_review_publishes_unapproved_lesson_on_open(self):
        files = {"file": ("curves.pdf", Path("examples/curves.pdf").read_bytes(), "application/pdf")}
        path = "/lessons/" + self.client.post("/lessons", files=files).json()["id"]
        self.assertEqual(self.client.get(path).status_code, 403)  # created under teacher review
        with patch.dict(os.environ, LESSON_REVIEW="auto"):
            self.assertTrue(self.client.get(path).json()["approved"])

    def test_live_auto_review_accepts_every_candidate(self):
        from test_live_pdf import ReviewedWorksheetVision
        from pipeline.reasoning.intent import RuleIntentProvider
        import live_bridge
        vision = ReviewedWorksheetVision()
        vision.version = "fixture"
        vision.extract = lambda *args: ()
        with TemporaryDirectory(ignore_cleanup_errors=True) as root, \
             patch.dict(os.environ, REVIEW_ROOT=root, LESSON_REVIEW="auto"), \
             patch("live_bridge.MODE", "live"), \
             patch("pipeline.adapters.gemini_vision.GeminiPdfVision", return_value=vision), \
             patch("pipeline.adapters.gemini_video.GeminiVideoObserver") as observer, \
             patch("pipeline.adapters.gemini_pauses.GeminiGapFinder") as finder, \
             patch("pipeline.adapters.youtube_metadata.YouTubeDataMetadata"), \
             patch("pipeline.adapters.gemini_intent.GeminiIntentProvider.from_config", return_value=RuleIntentProvider()):
            observer.return_value.version = "fixture"
            finder.return_value.version = "fixture-gaps"
            live_bridge.runtime.cache_clear()
            files = {"file": ("curves.pdf", Path("examples/curves.pdf").read_bytes(), "application/pdf")}
            created = self.client.post("/lessons", files=files)
            self.assertEqual(created.status_code, 200, created.text)
            key = created.json()["id"]
            self.assertFalse(live_bridge.FileReviewQueue(live_bridge.directory(key)).pending())
            lesson = self.client.get("/lessons/" + key).json()  # learner, no teacher involved
            self.assertTrue(lesson["approved"])
            item = next(b["id"] for b in lesson["pages"][0]["blocks"]
                        if "dashed curve in shared figure" in (b.get("description") or ""))
            result = self.client.post("/lessons/" + key + "/tutor",
                                      json=dict(item=item, cursor_x=3, question="How much higher is this one than the solid one?"))
            self.assertEqual(result.status_code, 200, result.text)
            self.assertIn("4 units higher", result.json()["answer"])
            live_bridge.runtime.cache_clear()

    def test_live_review_question_and_practice(self):
        from test_live_pdf import ReviewedWorksheetVision
        from pipeline.reasoning.intent import RuleIntentProvider
        import live_bridge
        vision = ReviewedWorksheetVision()
        vision.version = "fixture"
        vision.extract = lambda *args: ()
        with TemporaryDirectory(ignore_cleanup_errors=True) as root, patch.dict(os.environ, REVIEW_ROOT=root), \
             patch("live_bridge.MODE", "live"), \
             patch("pipeline.adapters.gemini_vision.GeminiPdfVision", return_value=vision), \
             patch("pipeline.adapters.gemini_video.GeminiVideoObserver") as observer, \
             patch("pipeline.adapters.gemini_pauses.GeminiGapFinder") as finder, \
             patch("pipeline.adapters.youtube_metadata.YouTubeDataMetadata"), \
             patch("pipeline.adapters.gemini_intent.GeminiIntentProvider.from_config", return_value=RuleIntentProvider()):
            observer.return_value.version = "fixture"
            finder.return_value.version = "fixture-gaps"
            live_bridge.runtime.cache_clear()
            files = {"file": ("curves.pdf", Path("examples/curves.pdf").read_bytes(), "application/pdf")}
            created = self.client.post("/lessons", files=files)
            self.assertEqual(created.status_code,200,created.text)
            path = "/lessons/" + created.json()["id"]
            self.assertEqual(self.client.get(path).status_code, 403)
            self.user = {"role":"educator","userId":"teacher"}
            keys = [entry["key"] for entry in self.client.get(path).json()["pending"]]
            self.assertTrue(keys)
            self.assertEqual(self.client.post(path+"/approve",json={}).status_code,409)
            self.assertTrue(self.client.post(path+"/approve",json={"reviewed":keys}).json()["approved"])
            self.user = {"role":"learner","userId":"student"}
            blocks = self.client.get(path).json()["pages"][0]["blocks"]
            item = next(b["id"] for b in blocks if "dashed curve in shared figure" in (b.get("description") or ""))
            def tutor(**kwargs):
                result = self.client.post(path+"/tutor",json=dict(item=item,cursor_x=3,**kwargs))
                self.assertEqual(result.status_code,200,result.text)
                return result.json()
            answer = tutor(question="How much higher is this one than the solid one?")
            self.assertIn("4 units higher",answer["answer"])
            self.assertTrue(answer["citations"])
            task = tutor()
            self.assertNotIn("answer_key", task)
            grade = tutor(answer="negative two",practice_id=task["item_id"],version=task["version"])
            self.assertIn(grade["status"], ("correct","incorrect","clarify"))
            live_bridge.runtime.cache_clear()
