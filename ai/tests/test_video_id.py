import unittest

from pipeline.errors import InputValidationError
from pipeline.sources import video_id


class VideoIdTests(unittest.TestCase):
    def test_supported_urls(self):
        for url in (
            "https://youtu.be/abcdefghijk?t=4", "https://www.youtube.com/watch?v=abcdefghijk",
            "https://m.youtube.com/shorts/abcdefghijk", "https://youtube.com/embed/abcdefghijk",
            "https://music.youtube.com/watch?v=abcdefghijk",
        ):
            with self.subTest(url=url):
                self.assertEqual(video_id(url), "abcdefghijk")

    def test_invalid_urls(self):
        for url in (None, 42, "", "http://youtu.be/abcdefghijk", "https://youtube.com.fake/watch?v=abcdefghijk",
                    "https://youtube.com/watch?v=abcdefghijk&v=", "https://youtube.com/watch?v=abcdefghijk&v=abcdefghijk",
                    "https://youtube.com@fake/watch?v=abcdefghijk", "https://[invalid", "https://youtu.be/short"):
            with self.subTest(url=url), self.assertRaises(InputValidationError):
                video_id(url)
