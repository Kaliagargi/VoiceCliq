"""Provider-independent tests for the Gemini intent adapter.

These use an in-process fake client. They verify request construction, schema handling,
error mapping and engine wiring only. They are NOT evidence of live model inference;
see tests_live/test_live_intent.py for real-model tests.
"""

import json
import unittest
from types import SimpleNamespace

from pipeline.adapters.credentials import require_secret
from pipeline.adapters.gemini_intent import GeminiIntentProvider, build_request, sanitise_candidates
from pipeline.config import PipelineConfig
from pipeline.contracts import Focus, PdfLocation, RequestContext, TurnMemory
from pipeline.errors import ConfigurationError, OutputValidationError, ProviderError
from pipeline.graph.fixtures import build_prepared_worksheet
from pipeline.graph.store import SQLiteGraphStore
from pipeline.reasoning.engine import ReasoningEngine


class StatusError(Exception):
    def __init__(self, code):
        super().__init__(f"status {code}")
        self.code = code


class FakeModels:
    def __init__(self, outputs):
        self.outputs = list(outputs)
        self.requests = []

    def generate_content(self, *, model, contents, config):
        self.requests.append((model, contents, config))
        item = self.outputs.pop(0)
        if isinstance(item, Exception):
            raise item
        usage = SimpleNamespace(prompt_token_count=100, candidates_token_count=20, thoughts_token_count=5)
        return SimpleNamespace(text=item if isinstance(item, str) else json.dumps(item), usage_metadata=usage)


def provider(*outputs):
    return GeminiIntentProvider("test-model", client=SimpleNamespace(models=FakeModels(outputs)))


CTX = RequestContext("owner-secret", "session-secret", ("lesson",), "en", "request-secret")


class GeminiIntentUnitTests(unittest.TestCase):
    def test_missing_secret_and_model_fail_explicitly(self):
        with self.assertRaises(ConfigurationError):
            require_secret("DRISHTIAI_TEST_UNSET_KEY", env={})
        with self.assertRaises(ConfigurationError):
            GeminiIntentProvider("", client=SimpleNamespace(models=FakeModels([])))
        with self.assertRaises(ConfigurationError):
            GeminiIntentProvider.from_config(PipelineConfig(), client=SimpleNamespace(models=FakeModels([])))

    def test_request_contains_only_question_glossary_and_previous_semantics(self):
        memory = TurnMemory("session-secret", "lesson", "rev", ("node-id",), "COMPARE_AT", 3.0, 9e9)
        request = json.loads(build_request("And at one?", ("solid curve",), memory))
        self.assertEqual(request, {"question": "And at one?", "visible_labels": ["solid curve"],
                                   "previous_turn": {"operation": "COMPARE_AT", "x": "3"}})
        self.assertNotIn("secret", json.dumps(request))
        self.assertNotIn("node-id", json.dumps(request))

    def test_sanitise_drops_empty_fields_and_rejects_unknown_operations(self):
        result = sanitise_candidates({"candidates": [{"operation": "VALUE_AT", "mentions": ["g", ""], "x": "",
                                                      "unit": None, "missing_slots": [], "spans": ["g"]}]})
        self.assertEqual(result, ({"operation": "VALUE_AT", "mentions": ["g"], "missing_slots": [], "spans": ["g"]},))
        for bad in ({}, {"candidates": []}, {"candidates": [{"operation": "ANSWER"}]}):
            with self.assertRaises(OutputValidationError):
                sanitise_candidates(bad)

    def test_transient_retry_auth_and_malformed_output(self):
        ok = {"candidates": [{"operation": "UNKNOWN", "mentions": [], "missing_slots": ["intent"], "spans": []}]}
        adapter = provider(StatusError(503), ok)
        self.assertEqual(adapter.parse_intent("hello", (), None, CTX, PipelineConfig())[0]["operation"], "UNKNOWN")
        self.assertEqual(adapter.calls[-1].attempts, 2)
        self.assertEqual(adapter.calls[-1].output_tokens, 25)
        with self.assertRaises(ProviderError):
            provider(StatusError(403)).parse_intent("hello", (), None, CTX, PipelineConfig())
        with self.assertRaises(StatusError):
            provider(StatusError(503), StatusError(503)).parse_intent("hello", (), None, CTX, PipelineConfig())
        with self.assertRaises(OutputValidationError):
            provider("not json").parse_intent("hello", (), None, CTX, PipelineConfig())

    def test_call_budget(self):
        adapter = GeminiIntentProvider("m", client=SimpleNamespace(models=FakeModels([])), max_calls=1)
        adapter.calls.append(None)
        with self.assertRaises(ProviderError):
            adapter.parse_intent("hello", (), None, CTX, PipelineConfig())


class GeminiIntentEngineWiringTests(unittest.TestCase):
    """MOCK wiring: canned model JSON flows through the real symbolic engine."""

    def test_release_gate_flows_through_checked_reasoning(self):
        store = SQLiteGraphStore()
        self.addCleanup(store.close)
        ref = build_prepared_worksheet(store, CTX, "lesson")
        focus = Focus("lesson", ref.scope.revision, "p1_curve_5", PdfLocation(1, "p1_curve_5"), 0, "curve_5", 3)
        compare = {"candidates": [{"operation": "COMPARE_AT", "mentions": ["this one", "the solid one"],
                                   "missing_slots": [], "spans": ["this one", "the solid one"]}]}
        follow = {"candidates": [{"operation": "FOLLOW_UP", "mentions": [], "x": "1", "missing_slots": [], "spans": []}]}
        invented = {"candidates": [{"operation": "VALUE_AT", "mentions": ["this one"], "x": "7",
                                    "missing_slots": [], "spans": ["this one"]}]}
        engine = ReasoningEngine(store, provider(compare, follow, invented), PipelineConfig())
        first = engine.ask_detailed(focus, "How much higher is this one than the solid one?", CTX.session_id, "t1", CTX)
        self.assertEqual(first.status, "answered")
        self.assertIn("4 units higher", first.answer)
        self.assertIn("4 units higher", engine.ask_detailed(focus, "And at one?", CTX.session_id, "t2", CTX).answer)
        # A model-invented x value that the learner never said must not produce an answer.
        self.assertNotEqual(engine.ask_detailed(focus, "What is this one here?", CTX.session_id, "t3", CTX).status, "answered")

    def test_it_refers_to_the_focused_curve(self):
        """Regression from live run 1: the model returned 'it' for the focused operand, which did not resolve."""
        store = SQLiteGraphStore()
        self.addCleanup(store.close)
        ref = build_prepared_worksheet(store, CTX, "lesson")
        focus = Focus("lesson", ref.scope.revision, "p1_curve_5", PdfLocation(1, "p1_curve_5"), 0, "curve_5", 3)
        compare = {"candidates": [{"operation": "COMPARE_AT", "mentions": ["it", "the other one"],
                                   "missing_slots": [], "spans": ["it", "the other one"]}]}
        engine = ReasoningEngine(store, provider(compare), PipelineConfig())
        answer = engine.ask_detailed(focus, "Compare it with the other one", CTX.session_id, "t1", CTX)
        self.assertEqual(answer.status, "answered")
        self.assertIn("4 units higher", answer.answer)


class LiteralQuotingTests(unittest.TestCase):
    """Regression from live voice run 1: the model silently 'corrected' misrecognised words in a mention."""

    def test_non_literal_mention_gets_one_corrective_request(self):
        text = "How far above the solid curve is in the dashed curve at x equals 1?"
        corrected = {"candidates": [{"operation": "COMPARE_AT", "mentions": ["is the dashed curve", "the solid curve"],
                                     "missing_slots": [], "spans": ["is the dashed curve"]}]}
        literal = {"candidates": [{"operation": "COMPARE_AT", "mentions": ["the dashed curve", "the solid curve"],
                                   "missing_slots": [], "spans": ["the dashed curve", "not in text"]}]}
        adapter = provider(corrected, literal)
        result = adapter.parse_intent(text, (), None, CTX, PipelineConfig())
        self.assertEqual(result[0]["mentions"], ["the dashed curve", "the solid curve"])
        self.assertEqual(result[0]["spans"], ["the dashed curve"])
        self.assertEqual(adapter.last_rejections, ["is the dashed curve"])
        second_request = json.loads(adapter._client.models.requests[1][1])
        self.assertIn("is the dashed curve", second_request["correction"])
        self.assertEqual(len(adapter.calls), 2)

    def test_literal_output_needs_no_second_call_and_persistent_errors_still_reach_the_validator(self):
        ok = {"candidates": [{"operation": "VALUE_AT", "mentions": ["this one"], "missing_slots": [], "spans": []}]}
        adapter = provider(ok)
        adapter.parse_intent("What is this one at 2?", (), None, CTX, PipelineConfig())
        self.assertEqual(len(adapter.calls), 1)
        bad = {"candidates": [{"operation": "VALUE_AT", "mentions": ["that one"], "missing_slots": [], "spans": []}]}
        adapter = provider(bad, bad)
        result = adapter.parse_intent("What is this one at 2?", (), None, CTX, PipelineConfig())
        self.assertEqual(result[0]["mentions"], ["that one"])  # unchanged; decode_candidate rejects it
        self.assertEqual(len(adapter.calls), 2)


if __name__ == "__main__":
    unittest.main()
