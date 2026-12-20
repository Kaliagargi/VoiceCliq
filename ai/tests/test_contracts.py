import json
import unittest

from pipeline.contracts import (
    Answer, AudioSpec, Claim, Evidence, EvidenceLink, Focus, PdfLocation,
    RequestContext, TurnMemory, VideoLocation, record_dict, require_integer,
    require_number, require_text, require_text_tuple,
)
from pipeline.errors import AccessDeniedError, InputValidationError


class RecordTests(unittest.TestCase):
    def test_validators(self):
        require_text(" −3 ", "raw")
        require_integer(0, "time")
        require_number(-3.5, "value")
        require_text_tuple(("a", "a"), "ordered", unique=False)
        for function, args in (
            (require_text, (None, "id")), (require_text, (" ", "id")),
            (require_integer, (True, "page")), (require_integer, (-1, "page")),
            (require_number, (float("nan"), "x")), (require_number, (True, "x")),
            (require_text_tuple, (["a"], "ids")), (require_text_tuple, (("a", "a"), "ids")),
        ):
            with self.subTest(function=function, args=args), self.assertRaises(InputValidationError):
                function(*args)

    def test_pdf_location(self):
        location = PdfLocation(1, "block", (0, 0.1, 0.8, 1))
        self.assertEqual(record_dict(location)["bbox"], [0, 0.1, 0.8, 1])
        for args in ((0, "b"), (True, "b"), (1, ""), (1, "b", (0, 0, 0, 1)),
                     (1, "b", (0, -0.1, 1, 1)), (1, "b", (0, 0, float("inf"), 1))):
            with self.subTest(args=args), self.assertRaises(InputValidationError):
                PdfLocation(*args)

    def test_video_location(self):
        self.assertEqual(record_dict(VideoLocation(0, 8)), {"time_ms": 0, "end_ms": 8})
        for args in ((-1,), (True,), (2, 1), (2, 3.5)):
            with self.subTest(args=args), self.assertRaises(InputValidationError):
                VideoLocation(*args)

    def test_context_scope(self):
        context = RequestContext("owner", "session", ("lesson",), "en", "req")
        context.require_lesson("lesson", "owner")
        with self.assertRaises(AccessDeniedError):
            context.require_lesson("lesson", "other")
        with self.assertRaises(AccessDeniedError):
            context.require_lesson("other", "owner")
        with self.assertRaises(InputValidationError):
            RequestContext("owner", "", ("lesson",), "en", "req")

    def test_focus(self):
        focus = Focus("lesson", "rev", "b", PdfLocation(1, "b"), 0, "curve", 0)
        self.assertEqual(record_dict(focus)["cursor_x"], 0)
        with self.assertRaises(InputValidationError):
            Focus("lesson", "rev", "b", PdfLocation(1, "a"), 0)
        with self.assertRaises(InputValidationError):
            Focus("lesson", "rev", "b", VideoLocation(0), -1)
        with self.assertRaises(InputValidationError):
            Focus("lesson", "rev", "b", VideoLocation(0), 1, cursor_x=float("inf"))

    def test_evidence(self):
        evidence = Evidence("e", PdfLocation(1, "b"), "rev", "native", "1", "proposed", raw_text="−3")
        self.assertEqual(record_dict(evidence)["raw_text"], "−3")
        video = Evidence("v", VideoLocation(0), "rev", "vision", "1", "disputed", crop_ref="crop:v",
                         timing_basis="approximate", modality="visible")
        self.assertEqual(video.modality, "visible")
        with self.assertRaises(InputValidationError):
            Evidence("e", PdfLocation(1, "b"), "rev", "native", "1", "accepted")
        with self.assertRaises(InputValidationError):
            Evidence("v", VideoLocation(0), "rev", "vision", "1", "proposed", raw_text="text")
        with self.assertRaises(InputValidationError):
            Evidence("e", PdfLocation(1, "b"), "rev", "native", "1", "invalid", raw_text="text")

    def test_claim(self):
        claim = Claim("c", "curve", "COEFFICIENT", -3, ("e",), "accepted", ("unitless",))
        self.assertEqual(record_dict(claim)["object"], -3)
        self.assertTrue(Claim("c", "curve", "FLAG", True, ("e",), "proposed").object)
        with self.assertRaises(InputValidationError):
            Claim("c", "curve", "COEFFICIENT", float("nan"), ("e",), "accepted")
        with self.assertRaises(InputValidationError):
            Claim("c", "curve", "COEFFICIENT", 0, (), "accepted")

    def test_answer_and_evidence_link(self):
        link = EvidenceLink("e", PdfLocation(1, "b"), "rev")
        answer = Answer("t", "answered", "4", "four", False, (link,), ("2 - (-2)",), "rev")
        self.assertEqual(record_dict(answer)["citations"][0]["evidence_id"], "e")
        clarification = Answer("t", "clarify", None, None, True, (), (), "rev", "Which curve?")
        self.assertTrue(clarification.uncertain)
        with self.assertRaises(InputValidationError):
            EvidenceLink("", PdfLocation(1, "b"), "rev")
        for args in (("t", "answered", "4", "four", True, (link,), (), "rev"),
                     ("t", "answered", "4", "four", False, (), (), "rev"),
                     ("t", "answered", "4", "four", False, (link,), (), "other"),
                     ("t", "clarify", None, None, True, (), (), "rev")):
            with self.subTest(args=args), self.assertRaises(InputValidationError):
                Answer(*args)

    def test_audio_spec(self):
        self.assertEqual(AudioSpec().frame_bytes, 3200)
        for kwargs in ({"channels": True}, {"sample_rate_hz": 8000}, {"encoding": "mp3"}, {"frame_ms": 10}):
            with self.subTest(kwargs=kwargs), self.assertRaises(InputValidationError):
                AudioSpec(**kwargs)

    def test_memory(self):
        memory = TurnMemory("s", "l", "r", ("a", "b"), "COMPARE_AT", 0, 12345)
        self.assertEqual(record_dict(memory)["last_x"], 0)
        with self.assertRaises(InputValidationError):
            TurnMemory("s", "l", "r", ("a",), "COMPARE_AT", 1, 0)

    def test_json_serialization(self):
        self.assertEqual(json.loads(json.dumps(record_dict(AudioSpec())))["sample_rate_hz"], 16000)
        with self.assertRaises(InputValidationError):
            record_dict({"not": "record"})
        with self.assertRaises(InputValidationError):
            record_dict(AudioSpec)
