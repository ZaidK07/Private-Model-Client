import { Download, FileText, Image as ImageIcon, Music, X } from "lucide-react";
import { Chip, IconButton } from "@/components/ui";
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
    <FileText className="h-3.5 w-3.5 text-[var(--accent-green)]" />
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
    <Chip
      tone="mint"
      leading={icon}
      label={filename}
      trailing={
        fileId && !onRemove ? (
          <IconButton
            label="Download file"
            size="sm"
            variant="ghost"
            onClick={() => void download()}
            icon={<Download className="h-3 w-3 text-[var(--brand-primary)]" />}
            className="!h-5 !w-5"
          />
        ) : onRemove ? (
          <IconButton
            label="Remove attachment"
            size="sm"
            variant="ghost"
            onClick={onRemove}
            icon={<X className="h-3 w-3" />}
            className="!h-5 !w-5 hover:!text-[var(--accent-danger)]"
          />
        ) : undefined
      }
    />
  );
}
