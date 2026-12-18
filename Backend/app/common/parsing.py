import base64
import csv
import io
from pathlib import Path

from docx import Document as DocxDocument
from openpyxl import load_workbook
from pptx import Presentation
from pypdf import PdfReader

_TEXT_EXTENSIONS = {
    ".txt",
    ".md",
    ".markdown",
    ".json",
    ".yaml",
    ".yml",
    ".toml",
    ".xml",
    ".py",
    ".js",
    ".ts",
    ".tsx",
    ".jsx",
    ".html",
    ".css",
    ".sql",
    ".sh",
    ".env",
    ".log",
}


def is_image_content_type(content_type: str, filename: str) -> bool:
    ext = Path(filename).suffix.lower()
    return content_type.startswith("image/") or ext in {".png", ".jpg", ".jpeg", ".webp", ".gif"}


def is_audio_content_type(content_type: str, filename: str) -> bool:
    ext = Path(filename).suffix.lower()
    return content_type.startswith("audio/") or ext in {".mp3", ".wav", ".m4a", ".ogg", ".webm"}


def bytes_to_data_url(data: bytes, content_type: str) -> str:
    b64 = base64.b64encode(data).decode("ascii")
    mime = content_type or "application/octet-stream"
    return f"data:{mime};base64,{b64}"


def extract_text_from_bytes(
    data: bytes,
    *,
    filename: str,
    content_type: str = "",
    max_chars: int = 120_000,
) -> str | None:
    """Extract clean readable text/markdown from common document & tabular formats."""
    ext = Path(filename).suffix.lower()

    if ext == ".pdf" or content_type == "application/pdf":
        reader = PdfReader(io.BytesIO(data))
        parts: list[str] = []
        for idx, page in enumerate(reader.pages, start=1):
            text = (page.extract_text() or "").strip()
            if text:
                parts.append(f"## Page {idx}\n{text}")
        return "\n\n".join(parts)[:max_chars] or None

    if ext == ".docx" or "wordprocessingml" in content_type:
        doc = DocxDocument(io.BytesIO(data))
        lines: list[str] = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                cells = [c.text.strip().replace("\n", " ") for c in row.cells]
                lines.append(" | ".join(cells))
        return "\n\n".join(lines)[:max_chars] or None

    if ext == ".pptx" or "presentationml" in content_type:
        prs = Presentation(io.BytesIO(data))
        slides_out: list[str] = []
        for idx, slide in enumerate(prs.slides, start=1):
            texts: list[str] = []
            for shape in slide.shapes:
                if shape.has_text_frame:
                    t = shape.text_frame.text.strip()
                    if t:
                        texts.append(t)
            if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
                notes = slide.notes_slide.notes_text_frame.text.strip()
                if notes:
                    texts.append(f"[Speaker Notes]: {notes}")
            if texts:
                slides_out.append(f"## Slide {idx}\n" + "\n".join(texts))
        return "\n\n".join(slides_out)[:max_chars] or None

    if ext in {".csv", ".tsv"} or content_type in {"text/csv", "text/tab-separated-values"}:
        decoded = data.decode("utf-8", errors="replace")
        delimiter = "\t" if ext == ".tsv" else ","
        reader = csv.reader(io.StringIO(decoded), delimiter=delimiter)
        rows = list(reader)
        if not rows:
            return None
        header = rows[0]
        preview = rows[1:201]
        md_lines = [
            "| " + " | ".join(header) + " |",
            "| " + " | ".join(["---"] * len(header)) + " |",
        ]
        for r in preview:
            padded = r + [""] * max(0, len(header) - len(r))
            cells = [c.replace("\n", " ") for c in padded[: len(header)]]
            md_lines.append("| " + " | ".join(cells) + " |")
        if len(rows) > 201:
            md_lines.append(f"\n*(Showing first 200 of {len(rows) - 1} rows)*")
        return "\n".join(md_lines)[:max_chars]

    if ext in {".xlsx", ".xlsm"} or "spreadsheetml" in content_type:
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        sheets_out: list[str] = []
        for sheet_name in wb.sheetnames[:10]:
            ws = wb[sheet_name]
            rows = list(ws.iter_rows(max_row=150, values_only=True))
            if not rows:
                continue
            header = [str(c if c is not None else "") for c in rows[0]]
            md = [
                f"## Sheet: {sheet_name}",
                "| " + " | ".join(header) + " |",
                "| " + " | ".join(["---"] * len(header)) + " |",
            ]
            for r in rows[1:]:
                vals = [
                    str(c if c is not None else "").replace("\n", " ")
                    for c in r[: len(header)]
                ]
                md.append("| " + " | ".join(vals) + " |")
            sheets_out.append("\n".join(md))
        return "\n\n".join(sheets_out)[:max_chars] or None

    if (
        ext in _TEXT_EXTENSIONS
        or content_type.startswith("text/")
        or content_type == "application/json"
    ):
        return data.decode("utf-8", errors="replace")[:max_chars]

    return None
