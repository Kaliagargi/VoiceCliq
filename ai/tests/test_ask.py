import unittest

from pipeline import Pipeline
from pipeline.errors import InputValidationError, OutputValidationError
from pipeline.providers import Prepared


class AskTests(unittest.TestCase):
    def test_question_type_and_empty_legacy_result(self):
        worker = Pipeline()
        lesson = worker.youtube("https://youtu.be/OU3XJsNX6HI")
        self.assertEqual(worker.ask(lesson, "plot", ""), {"answer": None, "uncertain": True, "citations": []})
        with self.assertRaises(InputValidationError):
            worker.ask(lesson, "plot", None)
        with self.assertRaises(InputValidationError):
            worker.ask(None, "plot", "vertex")

    def test_reject_non_string_provider_answer(self):
        class Provider(Prepared):
            def tutor(self, lesson, item, question):
                return {"answer": "unvalidated structured data"}

        worker = Pipeline(Provider())
        lesson = worker.youtube("https://youtu.be/OU3XJsNX6HI")
        with self.assertRaises(OutputValidationError):
            worker.ask(lesson, "plot", "vertex")
