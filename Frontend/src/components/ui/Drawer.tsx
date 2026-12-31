import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { IconButton } from "./IconButton";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerActions?: ReactNode;
  children: ReactNode;
  widthClass?: string;
  resizable?: boolean;
  defaultWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  storageKey?: string;
}

function getViewportMaxWidth(minWidth: number, maxWidth?: number): number {
  if (typeof window === "undefined") return maxWidth ?? 1200;
  const viewportCap = Math.max(minWidth, window.innerWidth - 48);
  return maxWidth !== undefined ? Math.min(maxWidth, viewportCap) : viewportCap;
}

function clampWidth(value: number, minWidth: number, maxWidth?: number): number {
  return Math.round(Math.min(Math.max(value, minWidth), getViewportMaxWidth(minWidth, maxWidth)));
}

function readStoredWidth(storageKey: string | undefined, fallback: number, minWidth: number, maxWidth?: number): number {
  if (!storageKey || typeof window === "undefined") return clampWidth(fallback, minWidth, maxWidth);
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      return clampWidth(parsed, minWidth, maxWidth);
    }
  } catch {
    // Ignore storage read errors in restricted contexts
  }
  return clampWidth(fallback, minWidth, maxWidth);
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  children,
  widthClass = "w-full max-w-2xl",
  resizable = false,
  defaultWidth = 672,
  minWidth = 360,
  maxWidth,
  storageKey,
}: DrawerProps) {
  const [width, setWidth] = useState<number>(() =>
    readStoredWidth(storageKey, defaultWidth, minWidth, maxWidth)
  );
  const [isResizing, setIsResizing] = useState(false);

  const isResizingRef = useRef(false);
  const pointerDownOnBackdropRef = useRef(false);
  const dragStartRef = useRef<{ x: number; width: number }>({ x: 0, width: defaultWidth });

  const persistWidth = useCallback(
    (next: number) => {
      if (!storageKey || typeof window === "undefined") return;
      try {
        window.localStorage.setItem(storageKey, String(next));
      } catch {
        // Ignore storage write errors in restricted contexts
      }
    },
    [storageKey]
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!resizable || !open) return;
    const onWindowResize = () => {
      setWidth((prev) => clampWidth(prev, minWidth, maxWidth));
    };
    onWindowResize();
    window.addEventListener("resize", onWindowResize);
    return () => window.removeEventListener("resize", onWindowResize);
  }, [resizable, open, minWidth, maxWidth]);

  useEffect(() => {
    if (!isResizing) return;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onPointerMove = (e: PointerEvent) => {
      const delta = dragStartRef.current.x - e.clientX;
      setWidth(clampWidth(dragStartRef.current.width + delta, minWidth, maxWidth));
    };

    const stopResize = (e: PointerEvent) => {
      const delta = dragStartRef.current.x - e.clientX;
      const finalWidth = clampWidth(dragStartRef.current.width + delta, minWidth, maxWidth);
      setWidth(finalWidth);
      persistWidth(finalWidth);
      isResizingRef.current = false;
      setIsResizing(false);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", stopResize);
    window.addEventListener("pointercancel", stopResize);

    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", stopResize);
      window.removeEventListener("pointercancel", stopResize);
    };
  }, [isResizing, minWidth, maxWidth, persistWidth]);

  const handleResizePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    e.stopPropagation();
    isResizingRef.current = true;
    dragStartRef.current = { x: e.clientX, width };
    setIsResizing(true);
  };

  const handleResizeDoubleClick = () => {
    const reset = clampWidth(defaultWidth, minWidth, maxWidth);
    setWidth(reset);
    persistWidth(reset);
  };

  const handleResizeKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = e.shiftKey ? 64 : 24;
    const delta = e.key === "ArrowLeft" ? step : -step;
    const next = clampWidth(width + delta, minWidth, maxWidth);
    setWidth(next);
    persistWidth(next);
  };

  const handleBackdropPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointerDownOnBackdropRef.current = e.target === e.currentTarget && !isResizingRef.current;
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (pointerDownOnBackdropRef.current && e.target === e.currentTarget && !isResizingRef.current) {
      onClose();
    }
    pointerDownOnBackdropRef.current = false;
  };

  if (!open) return null;

  const viewportMax = getViewportMaxWidth(minWidth, maxWidth);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 dark:bg-black/65"
      onPointerDown={handleBackdropPointerDown}
      onClick={handleBackdropClick}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={resizable ? { width: `${width}px`, maxWidth: "100vw" } : undefined}
        className={`relative ${resizable ? "shrink-0" : widthClass} h-full flex flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-lg)]`}
      >
        {resizable && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize panel"
            aria-valuemin={minWidth}
            aria-valuemax={viewportMax}
            aria-valuenow={width}
            title="Drag to resize (double-click to reset)"
            onPointerDown={handleResizePointerDown}
            onDoubleClick={handleResizeDoubleClick}
            onKeyDown={handleResizeKeyDown}
            className="group absolute inset-y-0 -left-1.5 z-20 flex w-3 cursor-col-resize touch-none items-center justify-center focus:outline-none"
          >
            <div
              className={`h-full w-0.5 transition-colors ${
                isResizing
                  ? "bg-[var(--brand-primary)]"
                  : "bg-transparent group-hover:bg-[var(--brand-primary)]/70 group-focus-visible:bg-[var(--brand-primary)]"
              }`}
            />
            <div
              className={`absolute h-10 w-1 rounded-full transition-opacity ${
                isResizing
                  ? "bg-[var(--brand-primary)] opacity-100"
                  : "bg-[var(--border-strong)] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
              }`}
            />
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
            {subtitle && <p className="truncate text-xs text-[var(--text-muted)]">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {headerActions}
            <IconButton label="Close drawer" icon={<X className="h-4 w-4" />} onClick={onClose} />
          </div>
        </div>
        <div
          className={`flex-1 overflow-y-auto p-5 ${isResizing ? "pointer-events-none select-none" : ""}`}
        >
          {children}
        </div>
      </aside>
    </div>
  );
}
