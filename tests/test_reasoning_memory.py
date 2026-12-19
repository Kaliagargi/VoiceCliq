import unittest
from dataclasses import replace
from decimal import Decimal as D

from pipeline.contracts import Answer, EvidenceLink, Focus, PdfLocation, RequestContext
from pipeline.errors import InputValidationError
from pipeline.reasoning.errors import ReasoningError
from pipeline.reasoning.memory import TurnStateStore
from pipeline.reasoning.resolution import BoundIntent, ResolutionIssue


class MemoryTests(unittest.TestCase):
    def setUp(self):
        self.now = 1000.0
        self.store = TurnStateStore(clock=lambda: self.now, ttl_seconds=300)
        self.ctx = RequestContext("owner", "session", ("lesson",), "en", "req")
        self.focus = Focus("lesson", "rev", "b", PdfLocation(1, "b"), 0, cursor_x=3)
        self.bound = BoundIntent("COMPARE_AT", self.focus, ("g", "f"), D(3), None, None, None, None, (), ())

    def answer(self, turn_id):
        return Answer(turn_id, "answered", "four", "four", False, (EvidenceLink("e", PdfLocation(1, "b"), "rev"),), (), "rev")

    def test_successful_memory_and_idempotent_cache(self):
        first = self.store.begin_turn(self.ctx, self.focus, "first", "compare")
        result = self.store.commit_turn(first, self.answer("first"), self.bound)
        self.assertEqual(self.store.begin_turn(self.ctx, self.focus, "first", "compare").cached, result)
        with self.assertRaises(InputValidationError):
            self.store.begin_turn(self.ctx, self.focus, "first", "different")
        second = self.store.begin_turn(self.ctx, self.focus, "second", "at one")
        self.assertEqual(second.previous, self.bound)
        self.assertEqual(second.memory.last_x, 3)
        with self.assertRaises(ReasoningError):
            self.store.begin_turn(self.ctx, self.focus, "second", "at one")

    def test_failed_and_cancelled_turns_never_overwrite_success(self):
        first = self.store.begin_turn(self.ctx, self.focus, "first", "compare")
        self.store.commit_turn(first, self.answer("first"), self.bound)
        second = self.store.begin_turn(self.ctx, self.focus, "second", "at one")
        self.assertTrue(self.store.cancel_turn(self.ctx, "second"))
        third = self.store.begin_turn(self.ctx, self.focus, "third", "at two")
        late = self.store.commit_turn(second, self.answer("second"), replace(self.bound, x=D(1)))
        self.assertEqual(late.status, "cancelled")
        self.assertEqual(third.previous.x, D(3))
        failure = Answer("third", "failed", None, None, True, (), (), "rev")
        self.store.commit_turn(third, failure)
        fourth = self.store.begin_turn(self.ctx, self.focus, "fourth", "followup")
        self.assertEqual(fourth.previous.x, D(3))

    def test_expiration_scope_and_clarification(self):
        first = self.store.begin_turn(self.ctx, self.focus, "first", "compare")
        partial = replace(self.bound, entities=("g", None), issues=(ResolutionIssue("rhs"),))
        clarification = Answer("first", "clarify", None, None, True, (), (), "rev", "Which other curve?")
        self.store.commit_turn(first, clarification, partial)
        second = self.store.begin_turn(self.ctx, self.focus, "second", "f")
        self.assertEqual(second.previous, partial)
        self.assertIsNone(second.memory)
        self.store.cancel_turn(self.ctx, "second")
        other = self.store.begin_turn(replace(self.ctx, owner_scope="other"), self.focus, "same", "f")
        self.assertIsNone(other.previous)
        changed = self.store.begin_turn(self.ctx, replace(self.focus, selection_epoch=1), "changed", "f")
        self.assertIsNone(changed.previous)
        self.store.cancel_turn(self.ctx, "changed")
        self.now += 301
        expired = self.store.begin_turn(self.ctx, self.focus, "expired", "f")
        self.assertIsNone(expired.previous)
        self.assertIsNone(expired.memory)

    def test_voice_cancellation_before_reasoning_starts_and_before_delivery(self):
        first = self.store.begin_turn(self.ctx, self.focus, "first", "compare")
        self.store.commit_turn(first, self.answer("first"), self.bound)
        self.assertTrue(self.store.cancel_turn(self.ctx, "not-yet", focus=self.focus))
        self.assertEqual(self.store.begin_turn(self.ctx, self.focus, "not-yet", "transcript").cached.status, "cancelled")
        second = self.store.begin_turn(self.ctx, self.focus, "second", "at one")
        self.store.commit_turn(second, self.answer("second"), replace(self.bound, x=D(1)))
        self.assertTrue(self.store.cancel_turn(self.ctx, "second", focus=self.focus))
        self.assertEqual(self.store.begin_turn(self.ctx, self.focus, "second", "at one").cached.status, "cancelled")
        third = self.store.begin_turn(self.ctx, self.focus, "third", "follow up")
        self.assertEqual(third.previous.x, D(3))
