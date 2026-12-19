import unittest

from pipeline.errors import OutputValidationError
from pipeline.providers import Prepared
from pipeline.worker import timeline


class TimelineProvider(Prepared):
    def __init__(self, observations, result):
        self.observations = observations
        self.result = result
        self.calls = 0

    def observe(self, key):
        return self.observations

    def describe(self, observation):
        self.calls += 1
        return self.result


class TimelineTests(unittest.TestCase):
    def test_sorted_and_independently_owned_output(self):
        observations = [{"id": "b", "ms": 100}, {"id": "a", "ms": 0, "timing_basis": "estimate"}]
        result = {"decision": "on_demand", "description": "curve", "visual": {"id": "v", "kind": "graph", "review_status": "verified"}}
        provider = TimelineProvider(observations, result)
        events = []
        lesson = timeline("abcdefghijk", provider, events.append)
        self.assertEqual([m["id"] for m in lesson["moments"]], ["a", "b"])
        self.assertEqual(lesson["moments"][0]["timing_basis"], "estimate")
        self.assertIn("visual", result)
        self.assertEqual(events, ["observe_video", "decide_and_describe"])

    def test_invalid_observations_rejected_before_provider_description(self):
        for observations in (None, [{"id": "a", "ms": True}], [{"id": "a", "ms": -1}],
                             [{"id": "a", "ms": 0}, {"id": "b", "ms": "invalid"}],
                             [{"id": "a", "ms": 0}, {"id": "a", "ms": 2}],
                             [{"id": "a", "ms": 0, "timing_basis": ""}]):
            with self.subTest(observations=observations):
                provider = TimelineProvider(observations, {"decision": "skip", "reason": "known"})
                with self.assertRaises(OutputValidationError):
                    timeline("abcdefghijk", provider, lambda stage: None)
                self.assertEqual(provider.calls, 0)

    def test_invalid_narration_decisions(self):
        observations = [{"id": "a", "ms": 0}]
        for response in (None, {"decision": "skip"}, {"decision": "on_demand", "description": 1}, {"decision": "auto"}):
            with self.subTest(response=response), self.assertRaises(OutputValidationError):
                timeline("abcdefghijk", TimelineProvider(observations, response), lambda stage: None)
