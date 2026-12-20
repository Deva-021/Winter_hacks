"""Minimal pure-Python PDF writer (stdlib only, no dependencies).

Supports what the planner report needs: multi-page A4 documents with
Helvetica/Bold text lines. Every character used is ASCII-safe; non-ASCII
is transliterated defensively by the caller (exporter).
"""
from __future__ import annotations

PAGE_W, PAGE_H = 595, 842  # A4 portrait, points
LINE_H = 15
TOP_MARGIN = 56
BOTTOM_MARGIN = 48
MAX_LINES = (PAGE_H - TOP_MARGIN - BOTTOM_MARGIN) // LINE_H


def _esc(text: str) -> str:
    return (text.replace("\\", r"\\").replace("(", r"\(")
            .replace(")", r"\)"))


def pdf_from_lines(pages: list[list[tuple[str, int]]]) -> bytes:
    """pages: list of pages; each page is a list of (text, font) where
    font is 0 (regular) or 1 (bold). Returns PDF bytes."""
    objs = []  # object bodies (1-indexed by position)

    def add(body: bytes) -> int:
        objs.append(body)
        return len(objs)

    # fonts
    regular = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica "
                  b">>")
    bold = add(b"<< /Type /Font /Subtype /Type1 /BaseFont "
               b"/Helvetica-Bold >>")

    page_ids = []
    content_ids = []
    for page in pages:
        ops = []
        y = PAGE_H - TOP_MARGIN
        for text, font in page:
            f = "/F2" if font == 1 else "/F1"
            size = "14" if font == 1 else "11"
            line = (f"{f} {size} Tf 1 0 0 1 56 {y} Tm ("
                    + _esc(text) + ") Tj")
            ops.append(line.encode("latin-1", "replace"))
            y -= LINE_H
        stream = b"BT\n" + b"\n".join(ops) + b"\nET"
        content_ids.append(add(
            b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n"
            + stream + b"\nendstream"))

    pages_id_placeholder = len(objs) + len(pages) + 1
    for content_id in content_ids:
        page_ids.append(add(
            f"<< /Type /Page /Parent {pages_id_placeholder} 0 R "
            f"/MediaBox [0 0 {PAGE_W} {PAGE_H}] "
            f"/Resources << /Font << /F1 {regular} 0 R "
            f"/F2 {bold} 0 R >> >> /Contents {content_id} 0 R >>"
            .encode()))

    pages_id = add(
        f"<< /Type /Pages /Kids [{' '.join(f'{p} 0 R' for p in page_ids)}] "
        f"/Count {len(page_ids)} >>".encode())
    assert pages_id == pages_id_placeholder, "object numbering drifted"
    catalog = add(f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode())

    # serialize with xref
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0] * (len(objs) + 1)
    for i, body in enumerate(objs, start=1):
        offsets[i] = len(out)
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref_at = len(out)
    n = len(objs) + 1
    out += f"xref\n0 {n}\n".encode()
    out += b"0000000000 65535 f \n"
    for i in range(1, n):
        out += f"{offsets[i]:010d} 00000 n \n".encode()
    out += (f"trailer\n<< /Size {n} /Root {catalog} 0 R >>\n"
            f"startxref\n{xref_at}\n%%EOF\n").encode()
    return bytes(out)
