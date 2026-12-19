import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { ArrowUp, Loader2, Paperclip, Plus, Square, Upload } from "lucide-react";
import { Button } from "./Button";
import { FileTrigger } from "./FileTrigger";
import { IconButton } from "./IconButton";

export interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  onFilesSelected?: (files: FileList | File[]) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  placeholder?: string;
  isStreaming?: boolean;
  uploading?: boolean;
  canSend?: boolean;
  /** Optional attachment chips rendered cleanly inside the top of the composer pill. */
  attachments?: ReactNode;
  /** Optional banner rendered above the input (e.g., branch edit indicator). */
  banner?: ReactNode;
  /** Optional trailing left-side metadata/hint next to the attach trigger. */
  leftExtras?: ReactNode;
  /** Max-width container utility class synced with conversation layout mode. */
  maxWidthClass?: string;
}

/**
 * Gemini-style unified floating composer bar with auto-growing borderless textarea,
 * clipboard file/image paste, drag-and-drop upload, inline attachments, and circular send/stop.
 */
export function ChatComposer({
  value,
  onChange,
  onSend,
  onStop,
  onFilesSelected,
  onKeyDown,
  placeholder = "Ask anything",
  isStreaming = false,
  uploading = false,
  canSend,
  attachments,
  banner,
  leftExtras,
  maxWidthClass = "max-w-3xl",
}: ChatComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const dragDepthRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);
  const readyToSend = canSend ?? Boolean(value.trim());

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 192)}px`;
  }, [value]);

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!onFilesSelected || uploading || !e.clipboardData) return;

    const dt = e.clipboardData;
    const files: File[] = [];
    if (dt.files && dt.files.length > 0) {
      files.push(...Array.from(dt.files));
    } else if (dt.items) {
      for (const item of Array.from(dt.items)) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
    }
    if (files.length === 0) return;

    const plainText = dt.getData("text/plain").trim();
    const isFileOrImagePaste =
      !plainText || files.some((f) => f.name && f.name === plainText);
    if (isFileOrImagePaste) {
      e.preventDefault();
    }
    onFilesSelected(files);
  };

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!onFilesSelected || uploading) return;
    if (!Array.from(e.dataTransfer?.types ?? []).includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!onFilesSelected || uploading) return;
    if (!Array.from(e.dataTransfer?.types ?? []).includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!onFilesSelected) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!onFilesSelected) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (uploading) return;
    const dropped = e.dataTransfer?.files;
    if (dropped && dropped.length > 0) {
      onFilesSelected(dropped);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (onKeyDown) {
      onKeyDown(e);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!isStreaming && !uploading && readyToSend) {
        onSend();
      }
    }
  };

  return (
    <div className={`mx-auto w-full ${maxWidthClass} space-y-2`}>
      {banner}

      <div
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative rounded-[28px] border px-4 pt-3.5 pb-2.5 transition-all ${
          isDragging
            ? "border-[var(--brand-primary)] bg-[var(--brand-soft)]/60 ring-2 ring-[var(--brand-primary)]/25 shadow-[var(--shadow-lg)]"
            : "border-[var(--composer-border)] bg-[var(--composer-bg)] shadow-[var(--composer-shadow)] focus-within:border-[var(--composer-focus-border)] focus-within:bg-[var(--composer-focus-bg)] focus-within:ring-3 focus-within:ring-[var(--brand-text)]/12"
        }`}
      >
        {isDragging && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[28px] bg-[var(--bg-elevated)]/90 backdrop-blur-xs">
            <span className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--brand-text)]">
              <Upload className="h-3.5 w-3.5" />
              Drop files, images, or audio to attach
            </span>
          </div>
        )}

        {attachments && (
          <div className="mb-2.5 flex flex-wrap gap-1.5">{attachments}</div>
        )}

        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onPaste={handlePaste}
          onKeyDown={handleKeyDown}
          className="block w-full resize-none border-0 bg-transparent px-1.5 py-0.5 text-[15px] leading-6 text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:outline-none max-h-48 overflow-y-auto"
        />

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {onFilesSelected && (
              <FileTrigger
                multiple
                disabled={uploading}
                onFilesSelected={onFilesSelected}
              >
                {(openPicker) => (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    pill
                    disabled={uploading}
                    onClick={openPicker}
                    leftIcon={
                      uploading ? (
                        <Loader2 className="h-4 w-4 animate-spin text-[var(--brand-text)]" />
                      ) : (
                        <Plus className="h-4 w-4" />
                      )
                    }
                    className="!h-8 !px-3 !text-xs !border !border-[var(--border-subtle)] !bg-[var(--composer-pill-bg)] !text-[var(--text-secondary)] hover:!bg-[var(--composer-pill-hover)] hover:!text-[var(--text-heading)]"
                  >
                    <span className="hidden sm:inline">Add files</span>
                    <Paperclip className="h-3.5 w-3.5 sm:hidden" />
                  </Button>
                )}
              </FileTrigger>
            )}
            {leftExtras}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isStreaming ? (
              <IconButton
                label="Stop generating"
                variant="danger"
                size="md"
                icon={<Square className="h-3.5 w-3.5 fill-current" />}
                onClick={onStop}
                className="!h-9 !w-9 !rounded-full"
              />
            ) : (
              <IconButton
                label="Send message"
                variant={readyToSend && !uploading ? "brand" : "secondary"}
                size="md"
                disabled={uploading || !readyToSend}
                icon={<ArrowUp className="h-4.5 w-4.5 stroke-[2.25]" />}
                onClick={onSend}
                className={`!h-9 !w-9 !rounded-full transition-all ${
                  !readyToSend || uploading
                    ? "!border !border-[var(--border-subtle)] !bg-[var(--composer-pill-bg)] !text-[var(--text-placeholder)]"
                    : "shadow-[var(--shadow-sm)]"
                }`}
              />
            )}
          </div>
        </div>
      </div>

      <p className="text-center text-[11px] text-[var(--text-placeholder)] select-none">
        Enter to send · Shift+Enter for new line
      </p>
    </div>
  );
}
