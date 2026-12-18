import json
from dataclasses import dataclass
from typing import Any

from langchain_core.tools import StructuredTool

from app.tools import ToolRuntimeContext
from app.tools.diagrams import ArtifactType, create_visual_artifact
from app.tools.files import ExportFormat, create_downloadable_file
from app.tools.image_gen import generate_image_to_s3
from app.tools.math_time import convert_datetime_timezone, evaluate_math
from app.tools.research import get_youtube_transcript, lookup_wikipedia, search_arxiv
from app.tools.web_extract import extract_url_content, find_in_page, read_page_chunk
from app.tools.web_search import run_web_search


@dataclass(frozen=True)
class ToolDefinitionInfo:
    name: str
    category: str
    description: str
    requires_approval: bool = False


BUILTIN_TOOL_CATALOG: list[ToolDefinitionInfo] = [
    ToolDefinitionInfo("web_search", "web", "Search the web for current information and URLs."),
    ToolDefinitionInfo(
        "fetch_webpage",
        "web",
        "Extract clean readable Markdown content from any URL (supports JS-rendered pages & PDFs).",
    ),
    ToolDefinitionInfo(
        "read_page_chunk",
        "web",
        "Read the next character slice of a long webpage previously fetched with fetch_webpage.",
    ),
    ToolDefinitionInfo(
        "find_in_page",
        "web",
        "Search for keywords inside a fetched webpage and return matching excerpts.",
    ),
    ToolDefinitionInfo(
        "create_file",
        "files",
        "Create a downloadable CSV, XLSX, PDF, DOCX, Markdown, or JSON file saved to private S3.",
    ),
    ToolDefinitionInfo(
        "create_artifact",
        "diagrams",
        "Render a Mermaid diagram, HTML preview, SVG, Markdown report, or code snippet.",
    ),
    ToolDefinitionInfo(
        "youtube_transcript",
        "research",
        "Extract metadata and full spoken transcript from a YouTube video URL or ID.",
    ),
    ToolDefinitionInfo(
        "wikipedia_lookup", "research", "Fetch a Wikipedia article summary and URL."
    ),
    ToolDefinitionInfo("arxiv_search", "research", "Search arXiv academic papers and abstracts."),
    ToolDefinitionInfo(
        "calculator", "math_time", "Evaluate exact or numerical mathematical expressions via SymPy."
    ),
    ToolDefinitionInfo(
        "datetime_timezone",
        "math_time",
        "Get current time or convert ISO timestamps across IANA timezones.",
    ),
    ToolDefinitionInfo(
        "generate_image",
        "media",
        "Generate an image from a prompt using the user's configured image model.",
    ),
]


def _json_out(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, default=str)


def build_builtin_tools(
    ctx: ToolRuntimeContext, *, enabled_names: set[str] | None = None
) -> list[StructuredTool]:
    """Build LangChain StructuredTools bound to the current tenant ToolRuntimeContext."""

    async def web_search(query: str, max_results: int = 8) -> str:
        """Search the web for up-to-date facts, articles, and URLs."""
        return _json_out(await run_web_search(ctx, query=query, max_results=max_results))

    async def fetch_webpage(url: str, offset: int = 0) -> str:
        """Extract clean readable Markdown content from a URL (HTML, SPA, or PDF/DOCX)."""
        return _json_out(await extract_url_content(ctx, url=url, offset=offset))

    async def read_page_chunk_tool(url: str, offset: int) -> str:
        """Read another character slice of a long page already fetched via fetch_webpage."""
        return _json_out(await read_page_chunk(ctx, url=url, offset=offset))

    async def find_in_page_tool(url: str, query: str) -> str:
        """Search for specific terms inside an extracted webpage."""
        return _json_out(await find_in_page(ctx, url=url, query=query))

    async def create_file_tool(
        filename: str,
        format: ExportFormat,
        content: str | None = None,
        rows: list[list[Any]] | None = None,
        title: str | None = None,
    ) -> str:
        """Generate a downloadable CSV, XLSX, PDF, DOCX, Markdown, or JSON file in private S3."""
        return _json_out(
            await create_downloadable_file(
                ctx, filename=filename, format=format, content=content, rows=rows, title=title
            )
        )

    def create_artifact_tool(
        artifact_type: ArtifactType,
        title: str,
        content: str,
        language: str | None = None,
    ) -> str:
        """Render a Mermaid diagram, SVG, HTML preview, Markdown report, or code artifact."""
        return _json_out(
            create_visual_artifact(
                ctx, artifact_type=artifact_type, title=title, content=content, language=language
            )
        )

    async def youtube_transcript_tool(url_or_id: str) -> str:
        """Extract title, author, and transcript from a YouTube video."""
        return _json_out(await get_youtube_transcript(url_or_id=url_or_id))

    async def wikipedia_lookup_tool(query: str, language: str = "en") -> str:
        """Look up a Wikipedia page summary."""
        return _json_out(await lookup_wikipedia(query=query, language=language))

    async def arxiv_search_tool(query: str, max_results: int = 5) -> str:
        """Search arXiv research papers."""
        return _json_out(await search_arxiv(query=query, max_results=max_results))

    def calculator_tool(expression: str, precision: int = 12) -> str:
        """Evaluate arithmetic or symbolic math expressions accurately."""
        return _json_out(evaluate_math(expression=expression, precision=precision))

    def datetime_timezone_tool(
        action: str = "now",
        datetime_iso: str | None = None,
        from_tz: str = "UTC",
        to_tz: str = "UTC",
    ) -> str:
        """Get current time or convert timestamps between IANA timezones."""
        return _json_out(
            convert_datetime_timezone(
                action=action, datetime_iso=datetime_iso, from_tz=from_tz, to_tz=to_tz
            )
        )

    async def generate_image_tool(prompt: str, size: str = "1024x1024") -> str:
        """Generate an image from a descriptive prompt."""
        return _json_out(await generate_image_to_s3(ctx, prompt=prompt, size=size))

    all_tools = [
        StructuredTool.from_function(
            coroutine=web_search, name="web_search", description=web_search.__doc__ or ""
        ),
        StructuredTool.from_function(
            coroutine=fetch_webpage, name="fetch_webpage", description=fetch_webpage.__doc__ or ""
        ),
        StructuredTool.from_function(
            coroutine=read_page_chunk_tool,
            name="read_page_chunk",
            description=read_page_chunk_tool.__doc__ or "",
        ),
        StructuredTool.from_function(
            coroutine=find_in_page_tool,
            name="find_in_page",
            description=find_in_page_tool.__doc__ or "",
        ),
        StructuredTool.from_function(
            coroutine=create_file_tool,
            name="create_file",
            description=create_file_tool.__doc__ or "",
        ),
        StructuredTool.from_function(
            func=create_artifact_tool,
            name="create_artifact",
            description=create_artifact_tool.__doc__ or "",
        ),
        StructuredTool.from_function(
            coroutine=youtube_transcript_tool,
            name="youtube_transcript",
            description=youtube_transcript_tool.__doc__ or "",
        ),
        StructuredTool.from_function(
            coroutine=wikipedia_lookup_tool,
            name="wikipedia_lookup",
            description=wikipedia_lookup_tool.__doc__ or "",
        ),
        StructuredTool.from_function(
            coroutine=arxiv_search_tool,
            name="arxiv_search",
            description=arxiv_search_tool.__doc__ or "",
        ),
        StructuredTool.from_function(
            func=calculator_tool, name="calculator", description=calculator_tool.__doc__ or ""
        ),
        StructuredTool.from_function(
            func=datetime_timezone_tool,
            name="datetime_timezone",
            description=datetime_timezone_tool.__doc__ or "",
        ),
        StructuredTool.from_function(
            coroutine=generate_image_tool,
            name="generate_image",
            description=generate_image_tool.__doc__ or "",
        ),
    ]

    if enabled_names is None:
        return all_tools
    return [t for t in all_tools if t.name in enabled_names]
