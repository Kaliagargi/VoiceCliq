import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from pipeline.errors import InputValidationError
from pipeline import Pipeline
from pipeline.config import PipelineConfig
from pipeline.providers import ROOT
from pipeline.sources import extract_pdf, read_pdf_source


class PdfInputTests(unittest.TestCase):
    def test_bounded_read(self):
        data = b"%PDF-1.7\n"
        self.assertEqual(read_pdf_source(data, len(data)), data)
        with TemporaryDirectory(dir=ROOT) as directory:
            path = Path(directory) / "sample.pdf"
            path.write_bytes(data)
            self.assertEqual(read_pdf_source(path, len(data)), data)
            with self.assertRaises(InputValidationError):
                read_pdf_source(path, len(data) - 1)
            with self.assertRaises(FileNotFoundError):
                read_pdf_source(path.with_name("missing.pdf"))

    def test_reject_invalid_source_and_limit(self):
        for source in (b"", b"not-pdf", None, 42):
            with self.subTest(source=source), self.assertRaises(InputValidationError):
                read_pdf_source(source)
        for limit in (0, -1, True):
            with self.subTest(limit=limit), self.assertRaises(InputValidationError):
                read_pdf_source(b"%PDF-", limit)

    def test_extract_pdf(self):
        pages = extract_pdf((ROOT / "examples/curves.pdf").read_bytes())
        self.assertEqual(pages[0]["page"], 1)
        self.assertIn("shared minimum", pages[0]["text"])
        for data in (b"%PDF-broken", b"text", "path.pdf"):
            with self.subTest(data=data), self.assertRaises(InputValidationError):
                extract_pdf(data)

    def test_configured_prepared_pdf_limits_are_applied(self):
        data = (ROOT / "examples/curves.pdf").read_bytes()
        with self.assertRaises(InputValidationError):
            extract_pdf(data, max_page_chars=10)
        with self.assertRaises(InputValidationError):
            extract_pdf(data, max_pages=True)
        with self.assertRaises(InputValidationError):
            Pipeline(config=PipelineConfig(max_page_chars=10)).pdf(data)
        self.assertEqual(Pipeline(config=PipelineConfig(max_pdf_pages=1)).pdf(data)["page_count"], 1)
