import { useEffect, useState } from "react";
import { Code2, Copy, Download, Eye } from "lucide-react";
import { Button, Drawer, toast } from "@/components/ui";
import { MarkdownRenderer } from "@/components/shared/MarkdownRenderer";
import { MermaidViewer } from "@/components/shared/MermaidViewer";
import { authorizedFetchRaw } from "@/lib/api";
import type { ArtifactRecord } from "@/types/api";

const MARKDOWN_EXT_RE = /\.(md|markdown|mdx)$/i;
const MARKDOWN_LANGS = new Set(["md", "markdown", "mdx"]);

function isMarkdownArtifact(artifact: ArtifactRecord | null): boolean {
  if (!artifact) return false;
  if (artifact.type === "markdown") return true;
  if (artifact.type === "file" || artifact.type === "code") {
    const lang = (artifact.language || "").toLowerCase();
    return MARKDOWN_LANGS.has(lang) || MARKDOWN_EXT_RE.test(artifact.title || "");
  }
  return false;
}

function getArtifactSubtitle(artifact: ArtifactRecord | null): string | undefined {
  if (!artifact) return undefined;
  if (artifact.type === "file" && isMarkdownArtifact(artifact)) return "MARKDOWN FILE";
  return artifact.type.toUpperCase();
}

function getDownloadFilename(artifact: ArtifactRecord): string {
  const base = artifact.title.trim() || "artifact";
  if (/\.[a-z0-9]{1,10}$/i.test(base)) return base;
  const rawLang = (artifact.language || "").toLowerCase();
  const ext = isMarkdownArtifact(artifact)
    ? "md"
    : rawLang && rawLang !== "file"
      ? rawLang
      : "txt";
  return `${base.toLowerCase().replace(/\s+/g, "_")}.${ext}`;
}

export function ArtifactDrawer({
  artifact,
  onClose,
}: {
  artifact: ArtifactRecord | null;
  onClose: () => void;
}) {
  const [viewMode, setViewMode] = useState<"preview" | "raw">("preview");
  const isMarkdown = isMarkdownArtifact(artifact);

  useEffect(() => {
    setViewMode("preview");
  }, [artifact?.id]);

  const downloadArtifact = async () => {
    if (!artifact) return;
    if (artifact.file_id) {
      const res = await authorizedFetchRaw(`/files/${artifact.file_id}/download`);
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = artifact.title;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const mime = isMarkdown ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8";
    const blob = new Blob([artifact.content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = getDownloadFilename(artifact);
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Drawer
      open={Boolean(artifact)}
      onClose={onClose}
      title={artifact?.title ?? "Artifact"}
      subtitle={getArtifactSubtitle(artifact)}
      resizable
      defaultWidth={720}
      minWidth={360}
      storageKey="pmc-artifact-drawer-width"
      headerActions={
        artifact && (
          <>
            {isMarkdown && (
              <div
                className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5"
                role="tablist"
                aria-label="Markdown view mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "preview"}
                  onClick={() => setViewMode("preview")}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === "preview"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Eye className="h-3 w-3" />
                  Preview
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "raw"}
                  onClick={() => setViewMode("raw")}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === "raw"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Code2 className="h-3 w-3" />
                  Raw
                </button>
              </div>
            )}
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Copy className="h-3.5 w-3.5" />}
              onClick={async () => {
                await navigator.clipboard.writeText(artifact.content);
                toast.success("Copied artifact");
              }}
            >
              Copy
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Download className="h-3.5 w-3.5" />}
              onClick={downloadArtifact}
            >
              Download
            </Button>
          </>
        )
      }
    >
      {artifact?.type === "mermaid" && <MermaidViewer code={artifact.content} />}
      {artifact?.type === "html" && (
        <iframe
          title={artifact.title}
          sandbox="allow-scripts"
          srcDoc={artifact.content}
          className="h-[75vh] w-full rounded-xl border border-[var(--border-subtle)] bg-white"
        />
      )}
      {artifact?.type === "svg" && (
        <div
          className="flex justify-center rounded-xl border border-[var(--border-subtle)] bg-white p-4"
          dangerouslySetInnerHTML={{ __html: artifact.content }}
        />
      )}
      {isMarkdown && artifact && (
        viewMode === "preview" ? (
          <div className="px-1 py-0.5">
            <MarkdownRenderer content={artifact.content} variant="document" />
          </div>
        ) : (
          <pre className="overflow-auto rounded-xl border border-[var(--border-code)] bg-[var(--bg-code)] p-4 text-xs leading-relaxed text-slate-100 whitespace-pre-wrap break-words">
            <code>{artifact.content}</code>
          </pre>
        )
      )}
      {artifact?.type === "image" && artifact.file_id && (
        <div className="flex flex-col items-center gap-3">
          <p className="text-xs text-[var(--text-muted)]">{artifact.content}</p>
          <Button
            variant="primary"
            leftIcon={<Download className="h-4 w-4" />}
            onClick={downloadArtifact}
          >
            Download Generated Image
          </Button>
        </div>
      )}
      {!isMarkdown && (artifact?.type === "code" || artifact?.type === "file") && (
        <pre className="overflow-auto rounded-xl border border-[var(--border-code)] bg-[var(--bg-code)] p-4 text-xs leading-relaxed text-slate-100">
          <code>{artifact.content}</code>
        </pre>
      )}
    </Drawer>
  );
}
