import { AlertCircle, CheckCircle2, Copy, Info, X } from "lucide-react";
import { create } from "zustand";
import { Button } from "./Button";
import { IconButton } from "./IconButton";

export type ToastTone = "success" | "error" | "info";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  /** When true, toast stays open until manually dismissed with the close button. */
  persistent?: boolean;
  /** Optional interactive action button rendered inside the toast. */
  action?: ToastAction;
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  persistent?: boolean;
  action?: ToastAction;
}

interface ToastState {
  toasts: ToastItem[];
  push: (toast: Omit<ToastItem, "id">) => void;
  dismiss: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (item) => {
    const id = crypto.randomUUID();
    set((s) => ({ toasts: [...s.toasts, { ...item, id }] }));
    if (!item.persistent) {
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 4200);
    }
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const toast = {
  success: (title: string, description?: string, options?: ToastOptions) =>
    useToastStore.getState().push({ title, description, tone: "success", ...options }),
  error: (title: string, description?: string, options?: ToastOptions) =>
    useToastStore.getState().push({ title, description, tone: "error", ...options }),
  info: (title: string, description?: string, options?: ToastOptions) =>
    useToastStore.getState().push({ title, description, tone: "info", ...options }),
};

export function ToastContainer() {
  const { toasts, dismiss } = useToastStore();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-lg)]"
        >
          {t.tone === "success" && (
            <CheckCircle2 className="h-4.5 w-4.5 text-[var(--accent-success)] shrink-0 mt-0.5" />
          )}
          {t.tone === "error" && (
            <AlertCircle className="h-4.5 w-4.5 text-[var(--accent-danger)] shrink-0 mt-0.5" />
          )}
          {t.tone === "info" && (
            <Info className="h-4.5 w-4.5 text-[var(--brand-primary)] shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-[var(--text-primary)]">{t.title}</p>
            {t.description && (
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">{t.description}</p>
            )}
            {t.action && (
              <div className="mt-2">
                <Button
                  size="sm"
                  variant="brand-outline"
                  leftIcon={<Copy className="h-3 w-3" />}
                  onClick={t.action.onClick}
                >
                  {t.action.label}
                </Button>
              </div>
            )}
          </div>
          <IconButton
            label="Dismiss notification"
            size="sm"
            variant="ghost"
            icon={<X className="h-4 w-4" />}
            onClick={() => dismiss(t.id)}
          />
        </div>
      ))}
    </div>
  );
}
