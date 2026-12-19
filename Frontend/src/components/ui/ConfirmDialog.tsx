import { useEffect } from "react";
import { AlertCircle, X } from "lucide-react";
import { Button } from "./Button";
import { IconButton } from "./IconButton";

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "warning" | "primary";
  loading?: boolean;
}

const TONE_BADGE_CLASS: Record<NonNullable<ConfirmDialogProps["tone"]>, string> = {
  danger: "bg-[var(--accent-danger-soft)] text-[var(--accent-danger)]",
  warning: "bg-[var(--accent-warning-soft)] text-[var(--accent-warning)]",
  primary: "bg-[var(--accent-success-soft)] text-[var(--accent-success)]",
};

const TONE_BUTTON_VARIANT = {
  danger: "danger",
  warning: "warning",
  primary: "primary",
} as const;

/**
 * Standardized confirmation dialog sharing the exact header/body/footer geometry
 * of Modal across all tones; only badge/button color and text content change.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  loading = false,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, loading, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/50 dark:bg-black/65 p-4 backdrop-blur-xs"
      onClick={() => !loading && onClose()}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-lg)] overflow-hidden"
      >
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] px-5 py-4">
          <h2 className="text-base font-semibold text-[var(--text-heading)]">{title}</h2>
          <IconButton
            label="Close dialog"
            disabled={loading}
            icon={<X className="h-4 w-4" />}
            onClick={onClose}
          />
        </div>

        <div className="flex items-start gap-3.5 px-5 py-5">
          <span
            aria-hidden="true"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${TONE_BADGE_CLASS[tone]}`}
          >
            <AlertCircle className="h-5 w-5" />
          </span>
          <p className="min-w-0 flex-1 pt-0.5 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
            {description}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-5 py-3">
          <Button variant="secondary" disabled={loading} onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button
            variant={TONE_BUTTON_VARIANT[tone]}
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
