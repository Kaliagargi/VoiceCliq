import unittest

from pipeline.config import PipelineConfig
from pipeline.contracts import RequestContext
from pipeline.errors import ConfigurationError, InputValidationError
from pipeline.ports import LivePorts, SourceRequest
from pipeline.providers import Prepared


class SourceAdapters:
    def analyze_pdf(self, data, request, progress):
        raise NotImplementedError

    def analyze_video(self, video_id, request, progress):
        raise NotImplementedError


class PortTests(unittest.TestCase):
    def test_source_request(self):
        context = RequestContext("owner", "s", (), "en", "r")
        request = SourceRequest("l", context, PipelineConfig(mode="live"))
        self.assertIs(request.context, context)
        with self.assertRaises(ConfigurationError):
            SourceRequest("l", context, PipelineConfig())
        with self.assertRaises(InputValidationError):
            SourceRequest("", context, PipelineConfig(mode="live"))

    def test_ports_require_live_adapters(self):
        adapter = SourceAdapters()
        self.assertIs(LivePorts(adapter, adapter).pdf, adapter)
        for kwargs in ({"pdf": None, "video": adapter}, {"pdf": Prepared(), "video": adapter},
                       {"pdf": adapter, "video": None}, {"pdf": adapter, "video": adapter, "intent": object()},
                       {"pdf": adapter, "video": adapter, "learning": object()}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ConfigurationError):
                LivePorts(**kwargs)

    def test_optional_ports_accept_independent_adapters(self):
        class Retrieval:
            def retrieve(self, focus, query, context):
                return ()

        adapter = SourceAdapters()
        retrieval = Retrieval()
        self.assertIs(LivePorts(adapter, adapter, retrieval=retrieval).retrieval, retrieval)
