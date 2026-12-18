import { Download, FileText, Image as ImageIcon, Music, X } from "lucide-react";
import { authorizedFetchRaw } from "@/lib/api";

export function AttachmentChip({
  fileId,
  filename,
  contentType,
  onRemove,
}: {
  fileId?: string;
  filename: string;
  contentType: string;
  onRemove?: () => void;
}) {
  const icon = contentType.startsWith("image/") ? (
    <ImageIcon className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
  ) : contentType.startsWith("audio/") ? (
    <Music className="h-3.5 w-3.5 text-[var(--accent-warning)]" />
  ) : (
    <FileText className="h-3.5 w-3.5 text-[var(--text-muted)]" />
  );

  const download = async () => {
    if (!fileId) return;
    const res = await authorizedFetchRaw(`/files/${fileId}/download`);
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)]">
      {icon}
      <span className="max-w-44 truncate">{filename}</span>
      {fileId && !onRemove && (
        <button
          type="button"
          onClick={download}
          title="Download file"
          className="text-[var(--brand-primary)] hover:opacity-80 cursor-pointer"
        >
          <Download className="h-3 w-3" />
        </button>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          title="Remove attachment"
          className="text-[var(--text-muted)] hover:text-[var(--accent-danger)] cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </span>
  );
}
