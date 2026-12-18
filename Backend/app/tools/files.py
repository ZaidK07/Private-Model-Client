import csv
import io
import json
from typing import Any, Literal
from uuid import uuid4

from docx import Document as DocxDocument
from openpyxl import Workbook
from reportlab.lib.pagesizes import LETTER
from reportlab.pdfgen import canvas

from app.modules.files import service as files_service
from app.tools import ToolRuntimeContext

ExportFormat = Literal["csv", "xlsx", "pdf", "docx", "md", "json", "txt"]


def _build_file_bytes(
    *,
    fmt: ExportFormat,
    content: str | None = None,
    rows: list[list[Any]] | None = None,
    title: str | None = None,
) -> tuple[bytes, str]:
    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        if rows:
            writer.writerows(rows)
        elif content:
            buf.write(content)
        return buf.getvalue().encode("utf-8"), "text/csv"

    if fmt == "xlsx":
        wb = Workbook()
        ws = wb.active
        if title:
            ws.title = title[:31]
        for row in rows or []:
            ws.append(row)
        if not rows and content:
            for line in content.splitlines():
                ws.append([line])
        out = io.BytesIO()
        wb.save(out)
        return (
            out.getvalue(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

    if fmt == "docx":
        doc = DocxDocument()
        if title:
            doc.add_heading(title, level=1)
        for para in (content or "").split("\n\n"):
            if para.strip():
                doc.add_paragraph(para.strip())
        if rows:
            table = doc.add_table(rows=len(rows), cols=max(len(r) for r in rows))
            for r_idx, row in enumerate(rows):
                for c_idx, val in enumerate(row):
                    table.cell(r_idx, c_idx).text = str(val)
        out = io.BytesIO()
        doc.save(out)
        return (
            out.getvalue(),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )

    if fmt == "pdf":
        out = io.BytesIO()
        pdf = canvas.Canvas(out, pagesize=LETTER)
        width, height = LETTER
        y = height - 54
        if title:
            pdf.setFont("Helvetica-Bold", 14)
            pdf.drawString(50, y, title[:90])
            y -= 26
        pdf.setFont("Helvetica", 10)
        text_body = content or "\n".join(", ".join(map(str, r)) for r in (rows or []))
        for line in text_body.splitlines():
            # Wrap lines cleanly at ~92 chars
            chunks = [line[i : i + 92] for i in range(0, max(len(line), 1), 92)]
            for chunk in chunks:
                if y < 54:
                    pdf.showPage()
                    pdf.setFont("Helvetica", 10)
                    y = height - 54
                pdf.drawString(50, y, chunk)
                y -= 14
        pdf.save()
        return out.getvalue(), "application/pdf"

    if fmt == "json":
        payload = rows if rows is not None else content
        if isinstance(payload, str):
            try:
                payload = json.loads(payload)
            except Exception:
                pass
        return json.dumps(payload, indent=2, ensure_ascii=False).encode("utf-8"), "application/json"

    if fmt == "md":
        return (content or "").encode("utf-8"), "text/markdown"

    return (content or "").encode("utf-8"), "text/plain"


async def create_downloadable_file(
    ctx: ToolRuntimeContext,
    *,
    filename: str,
    format: ExportFormat,
    content: str | None = None,
    rows: list[list[Any]] | None = None,
    title: str | None = None,
) -> dict[str, Any]:
    """Generate a document or spreadsheet and upload it to the user's private S3 bucket."""
    if not filename.lower().endswith(f".{format}"):
        filename = f"{filename}.{format}"

    raw_bytes, mime_type = _build_file_bytes(fmt=format, content=content, rows=rows, title=title)
    stored = await files_service.save_uploaded_file(
        ctx.db,
        filename=filename,
        content_type=mime_type,
        data=raw_bytes,
        category="generated",
        extracted_text=content[:50000] if content else None,
    )

    artifact = {
        "id": str(uuid4()),
        "type": "file",
        "title": stored.filename,
        "content": content or f"Generated {stored.filename} ({stored.size_bytes} bytes)",
        "language": format,
        "file_id": str(stored.id),
    }
    ctx.emitted_artifacts.append(artifact)

    return {
        "status": "ok",
        "file_id": str(stored.id),
        "filename": stored.filename,
        "content_type": stored.content_type,
        "size_bytes": stored.size_bytes,
        "download_path": f"/api/v1/files/{stored.id}/download",
    }
