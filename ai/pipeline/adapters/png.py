"""Minimal standard-library PNG encoder for RGB crops (no imaging dependency)."""

import struct
import zlib


def encode_rgb_png(width: int, height: int, stride: int, pixels: bytes) -> bytes:
    """Encode 8-bit RGB rows (row stride in bytes) as a PNG image."""
    if width <= 0 or height <= 0 or stride < width * 3 or len(pixels) < stride * (height - 1) + width * 3:
        raise ValueError("Invalid RGB bitmap geometry.")
    rows = b"".join(b"\x00" + pixels[y * stride:y * stride + width * 3] for y in range(height))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows, 6)) + chunk(b"IEND", b"")
