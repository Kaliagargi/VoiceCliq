import re
from os import PathLike
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from threading import Lock
from .errors import InputValidationError
from .config import MAX_PAGE_CHARS, MAX_PDF_BYTES, MAX_PDF_PAGES


LIMIT = MAX_PDF_BYTES
_pdf_lock = Lock()  # PDFium is not thread-safe.


def video_id(url: str) -> str:
    """Extract one canonical YouTube ID from an exact supported HTTPS host."""
    if not isinstance(url, str) or not url.strip():
        raise InputValidationError("Paste a single HTTPS YouTube watch, Shorts or youtu.be link.")
    try:
        parts = urlsplit(url.strip())
    except ValueError as exc:
        raise InputValidationError("Malformed YouTube URL.") from exc
    key = ""
    if parts.scheme == "https" and parts.netloc.lower() == "youtu.be":
        key = parts.path.removeprefix("/")
    elif parts.scheme == "https" and parts.netloc.lower() in {
        "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"
    }:
        if parts.path == "/watch":
            ids = parse_qs(parts.query, keep_blank_values=True).get("v", [])
            key = ids[0] if len(ids) == 1 else ""
        elif parts.path.startswith(("/shorts/", "/embed/")):
            key = parts.path.split("/", 2)[-1]
    if not re.fullmatch("[a-zA-Z0-9_-]{11}", key):
        raise InputValidationError("Paste a single HTTPS YouTube watch, Shorts or youtu.be link.")
    return key


def read_pdf_source(source: str | PathLike[str] | bytes, max_bytes: int = LIMIT) -> bytes:
    """Read a PDF with a bounded file read, then check size and header."""
    if type(max_bytes) is not int or max_bytes <= 0:
        raise InputValidationError("PDF byte limit must be a positive integer.")
    if isinstance(source, bytes):
        data = source
    elif isinstance(source, (str, PathLike)):
        with Path(source).open("rb") as stream:
            data = stream.read(max_bytes + 1)
    else:
        raise InputValidationError("PDF source must be a path or bytes.")
    if len(data) > max_bytes or not data.startswith(b"%PDF-"):
        raise InputValidationError(f"Choose a valid PDF no larger than {max_bytes} bytes.")
    return data


def extract_pdf(data: bytes, *, max_bytes: int = LIMIT, max_pages: int = MAX_PDF_PAGES,
                max_page_chars: int = MAX_PAGE_CHARS) -> list[dict]:
    """Extract native text from the bounded prepared-mode PDF, one page at a time."""
    if not isinstance(data, bytes):
        raise InputValidationError("PDF extraction requires bytes.")
    if type(max_pages) is not int or max_pages <= 0 or type(max_page_chars) is not int or max_page_chars <= 0:
        raise InputValidationError("PDF page and character limits must be positive integers.")
    read_pdf_source(data, max_bytes)
    import pypdfium2 as pdfium
    with _pdf_lock:
        try:
            with pdfium.PdfDocument(data) as doc:
                if not 1 <= len(doc) <= max_pages:
                    raise InputValidationError(f"Use a PDF with 1 to {max_pages} pages.")
                pages = []
                for i in range(len(doc)):
                    page = doc[i]
                    try:
                        text = page.get_textpage()
                        try:
                            if text.count_chars() > max_page_chars:
                                raise InputValidationError("This page exceeds the demo text limit.")
                            content = text.get_text_bounded().strip()
                        finally:
                            text.close()
                    finally:
                        page.close()
                    pages.append({"page":i+1, "text":content})
                return pages
        except pdfium.PdfiumError as exc:
            raise InputValidationError("Cannot open this PDF. Try an unencrypted copy.") from exc
