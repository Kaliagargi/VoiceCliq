import unittest

from pipeline import Pipeline
from pipeline.errors import InputValidationError, OutputValidationError
from pipeline.providers import Prepared


class PracticeTests(unittest.TestCase):
    def test_missing_and_valid_practice(self):
        worker = Pipeline()
        lesson = worker.youtube("https://youtu.be/OU3XJsNX6HI")
        self.assertEqual(worker.practice(lesson, "plot")["answer_key"], "2")
        with self.assertRaises(InputValidationError):
            worker.practice(None, "plot")
        with self.assertRaises(InputValidationError):
            worker.practice(lesson, "missing")

    def test_malformed_provider_practice_result(self):
        for response in ("ab", ("Question",), ("Question", 2), ("Question", " ")):
            class Provider(Prepared):
                def practice(self, lesson, item):
                    return response

            worker = Pipeline(Provider())
            lesson = worker.youtube("https://youtu.be/OU3XJsNX6HI")
            with self.subTest(response=response), self.assertRaises(OutputValidationError):
                worker.practice(lesson, "plot")
