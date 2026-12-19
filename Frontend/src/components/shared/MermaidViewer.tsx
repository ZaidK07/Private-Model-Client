import { useEffect, useId, useState } from "react";
import mermaid from "mermaid";
import { Code2, Download, Eye, ZoomIn, ZoomOut } from "lucide-react";
import { IconButton } from "@/components/ui";
import { useUiStore } from "@/stores/uiStore";

let lastMermaidTheme: "default" | "dark" | null = null;

export function MermaidViewer({ code }: { code: string }) {
  const theme = useUiStore((s) => s.theme);
  const uid = useId().replace(/:/g, "_");
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const mermaidTheme = theme === "dark" ? "dark" : "default";
    if (lastMermaidTheme !== mermaidTheme) {
      mermaid.initialize({
        startOnLoad: false,
        theme: mermaidTheme,
        securityLevel: "strict",
      });
      lastMermaidTheme = mermaidTheme;
    }

    let cancelled = false;
    (async () => {
      try {
        const { svg: rendered } = await mermaid.render(`pmc_mmd_${uid}_${mermaidTheme}`, code);
        if (!cancelled) {
          setSvg(rendered);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Invalid Mermaid syntax");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [code, uid, theme]);

  const handleDownloadSvg = () => {
    if (!svg) return;
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "diagram.svg";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 py-1.5">
        <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase">
          Mermaid Diagram
        </span>
        <div className="flex items-center gap-1">
          <IconButton
            label="Zoom out"
            size="sm"
            icon={<ZoomOut className="h-3.5 w-3.5" />}
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
          />
          <IconButton
            label="Zoom in"
            size="sm"
            icon={<ZoomIn className="h-3.5 w-3.5" />}
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
          />
          <IconButton
            label={showCode ? "View diagram" : "View source"}
            size="sm"
            icon={showCode ? <Eye className="h-3.5 w-3.5" /> : <Code2 className="h-3.5 w-3.5" />}
            onClick={() => setShowCode((v) => !v)}
          />
          {svg && (
            <IconButton
              label="Download SVG"
              size="sm"
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={handleDownloadSvg}
            />
          )}
        </div>
      </div>
      {showCode || error ? (
        <div className="p-3">
          {error && (
            <p className="mb-2 text-xs text-[var(--accent-danger)]">Render error: {error}</p>
          )}
          <pre className="overflow-x-auto text-xs text-[var(--text-secondary)]">{code}</pre>
        </div>
      ) : (
        <div className="overflow-auto p-4 flex justify-center bg-[var(--bg-subtle)]/40">
          <div
            style={{ transform: `scale(${zoom})`, transformOrigin: "top center" }}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>
      )}
    </div>
  );
}
