import struct
import unittest
from dataclasses import replace

from pipeline.contracts import AudioSpec
from pipeline.errors import InputValidationError
from pipeline.voice.audio import FrameState, SpeechState, detect_speech, validate_frame
from pipeline.voice.contracts import VoicePolicy
from pipeline.voice.errors import AudioFrameError


class AudioFrameTests(unittest.TestCase):
    def setUp(self):
        self.spec = AudioSpec()
        self.policy = VoicePolicy(max_audio_seconds=1)
        self.full = b"\x00\x00" * 1600

    def test_sequential_duplicates_and_short_final_frame(self):
        first = validate_frame(self.spec, 0, self.full, FrameState(), self.policy)
        self.assertEqual(first.state.total_bytes, 3200)
        duplicate = validate_frame(self.spec, 0, self.full, first.state, self.policy)
        self.assertFalse(duplicate.accepted)
        self.assertEqual(duplicate.state, first.state)
        last = validate_frame(self.spec, 1, b"\x00\x00" * 100, first.state, self.policy)
        self.assertTrue(last.state.partial_received)
        with self.assertRaises(AudioFrameError):
            validate_frame(self.spec, 2, self.full, last.state, self.policy)

    def test_invalid_sequence_pcm_and_budget(self):
        for sequence, pcm in ((1, self.full), (-1, self.full), (True, self.full), (0, b""), (0, b"x"), (0, self.full + b"\x00\x00"),
                              (0, b"RIFF0000WAVE" + b"\x00" * (3200 - 12))):
            with self.subTest(sequence=sequence, size=len(pcm)), self.assertRaises(AudioFrameError):
                validate_frame(self.spec, sequence, pcm, FrameState(), self.policy)
        state = FrameState()
        for sequence in range(10):
            state = validate_frame(self.spec, sequence, self.full, state, self.policy).state
        self.assertEqual(state.total_bytes, 32000)
        with self.assertRaises(AudioFrameError):
            validate_frame(self.spec, 10, self.full, state, self.policy)

    def test_policy_and_state_validation(self):
        self.assertFalse(VoicePolicy().auto_endpoint)
        for args in ({"max_audio_seconds": 31}, {"rms_threshold": 0}, {"auto_endpoint": 1}):
            with self.subTest(args=args), self.assertRaises(InputValidationError):
                VoicePolicy(**args)
        with self.assertRaises(InputValidationError):
            FrameState(total_bytes=1)
        with self.assertRaises(InputValidationError):
            SpeechState(samples=1, silent_samples=2)

    def test_optional_endpoint_and_manual_mode(self):
        policy = VoicePolicy(auto_endpoint=True, no_speech_timeout_ms=200, trailing_silence_ms=200)
        state = SpeechState()
        silent = detect_speech(self.full, self.spec, state, policy)
        self.assertEqual(detect_speech(self.full, self.spec, silent.state, policy).event, "no_speech")
        loud = struct.pack("<h", 2000) * 1600
        started = detect_speech(loud, self.spec, SpeechState(), policy)
        self.assertEqual(started.event, "speech_started")
        silent = detect_speech(self.full, self.spec, started.state, policy)
        end = detect_speech(self.full, self.spec, silent.state, policy)
        self.assertEqual((end.event, end.reason), ("end", "trailing_silence"))
        manual = replace(policy, auto_endpoint=False)
        self.assertEqual(detect_speech(self.full, self.spec, silent.state, manual).event, "continue")
        duration = detect_speech(self.full, self.spec, SpeechState(samples=14400), self.policy)
        self.assertEqual(duration.reason, "max_duration")
