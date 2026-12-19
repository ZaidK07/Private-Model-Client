import { Copy, Download } from "lucide-react";
import { Button, Drawer, toast } from "@/components/ui";
import { MarkdownRenderer } from "@/components/shared/MarkdownRenderer";
import { MermaidViewer } from "@/components/shared/MermaidViewer";
import { authorizedFetchRaw } from "@/lib/api";
import type { ArtifactRecord } from "@/types/api";

export function ArtifactDrawer({
  artifact,
  onClose,
}: {
  artifact: ArtifactRecord | null;
  onClose: () => void;
}) {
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
    const blob = new Blob([artifact.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${artifact.title.toLowerCase().replace(/\s+/g, "_")}.${artifact.language || "txt"}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Drawer
      open={Boolean(artifact)}
      onClose={onClose}
      title={artifact?.title ?? "Artifact"}
      subtitle={artifact?.type.toUpperCase()}
      headerActions={
        artifact && (
          <>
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
      {artifact?.type === "markdown" && <MarkdownRenderer content={artifact.content} />}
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
      {(artifact?.type === "code" || artifact?.type === "file") && (
        <pre className="overflow-auto rounded-xl border border-[var(--border-code)] bg-[var(--bg-code)] p-4 text-xs text-slate-100">
          <code>{artifact.content}</code>
        </pre>
      )}
    </Drawer>
  );
}
