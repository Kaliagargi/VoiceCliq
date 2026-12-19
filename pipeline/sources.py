import re
from urllib.parse import urlsplit, parse_qs
from threading import Lock
from .errors import InputValidationError


LIMIT = 20 * 1024 * 1024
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


def extract_pdf(data: bytes) -> list[dict]:
    if len(data) > LIMIT or not data.startswith(b"%PDF-"):
        raise ValueError("Choose a PDF under 20 MB.")
    import pypdfium2 as pdfium
    with _pdf_lock:
        try:
            with pdfium.PdfDocument(data) as doc:
                if not 1 <= len(doc) <= 20:
                    raise ValueError("Use a PDF with 1 to 20 pages.")
                pages = []
                for i in range(len(doc)):
                    page = doc[i]
                    try:
                        text = page.get_textpage()
                        try:
                            if text.count_chars() > 50000:
                                raise ValueError("This page exceeds the demo text limit.")
                            content = text.get_text_bounded().strip()
                        finally:
                            text.close()
                    finally:
                        page.close()
                    pages.append({"page":i+1, "text":content})
                return pages
        except pdfium.PdfiumError as exc:
            raise ValueError("Cannot open this PDF. Try an unencrypted copy.") from exc
