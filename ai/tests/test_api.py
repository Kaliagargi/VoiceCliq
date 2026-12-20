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
             patch("pipeline.adapters.youtube_metadata.YouTubeDataMetadata"), \
             patch("pipeline.adapters.gemini_intent.GeminiIntentProvider.from_config", return_value=RuleIntentProvider()):
            observer.return_value.version = "fixture"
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
             patch("pipeline.adapters.youtube_metadata.YouTubeDataMetadata"), \
             patch("pipeline.adapters.gemini_intent.GeminiIntentProvider.from_config", return_value=RuleIntentProvider()):
            observer.return_value.version = "fixture"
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
