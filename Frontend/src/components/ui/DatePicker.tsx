import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import { Button } from "./Button";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export interface DatePickerProps {
  label?: string;
  value?: string;
  onChange: (isoDate: string) => void;
  placeholder?: string;
  pill?: boolean;
  clearable?: boolean;
  disabled?: boolean;
}

export function DatePicker({
  label,
  value = "",
  onChange,
  placeholder = "Select date...",
  pill = false,
  clearable = true,
  disabled = false,
}: DatePickerProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const parsedSelected = value ? new Date(`${value}T00:00:00`) : null;
  const initialDate =
    parsedSelected && !Number.isNaN(parsedSelected.getTime()) ? parsedSelected : new Date();

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());
  const [coords, setCoords] = useState<{ top: number; left: number; flip: boolean }>({
    top: 0,
    left: 0,
    flip: false,
  });

  useEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const flip = window.innerHeight - rect.bottom < 320 && rect.top > 320;
    setCoords({
      top: flip ? rect.top - 6 : rect.bottom + 6,
      left: Math.min(rect.left, window.innerWidth - 292),
      flip,
    });

    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  const calendarDays = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (Date | null)[] = [];
    for (let i = 0; i < firstDay; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) cells.push(new Date(viewYear, viewMonth, d));
    return cells;
  }, [viewYear, viewMonth]);

  const todayIso = toIsoDate(new Date());

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && <span className="text-xs font-medium text-[var(--text-secondary)]">{label}</span>}

      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`flex h-9.5 w-full items-center justify-between gap-2 border bg-[var(--bg-surface)] px-3 text-left text-[13px] transition-all cursor-pointer disabled:opacity-50 ${
          pill ? "rounded-full" : "rounded-md"
        } ${
          open
            ? "border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/12"
            : "border-[var(--border-input)] hover:border-[var(--border-strong)]"
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Calendar className="h-3.5 w-3.5 text-[var(--text-placeholder)] shrink-0" />
          <span
            className={`truncate ${
              value ? "text-[var(--text-primary)]" : "text-[var(--text-placeholder)]"
            }`}
          >
            {value || placeholder}
          </span>
        </span>
        {clearable && value && (
          <span
            role="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
            className="text-[var(--text-muted)] hover:text-[var(--accent-danger)]"
          >
            <X className="h-3.5 w-3.5" />
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: "fixed",
              left: `${coords.left}px`,
              top: coords.flip ? undefined : `${coords.top}px`,
              bottom: coords.flip ? `${window.innerHeight - coords.top}px` : undefined,
            }}
            className="z-[1300] w-[280px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-lg)]"
          >
            <div className="mb-3 flex items-center justify-between">
              <button
                type="button"
                onClick={prevMonth}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-[13px] font-medium text-[var(--text-heading)]">
                {MONTHS[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                onClick={nextMonth}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[var(--text-placeholder)] mb-1">
              {WEEKDAYS.map((d) => (
                <span key={d} className="py-1">
                  {d}
                </span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarDays.map((cell, idx) => {
                if (!cell) return <span key={idx} className="h-8" />;
                const iso = toIsoDate(cell);
                const isSelected = iso === value;
                const isToday = iso === todayIso;
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => {
                      onChange(iso);
                      setOpen(false);
                    }}
                    className={`flex h-8 w-8 items-center justify-center rounded-full text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-[var(--brand-primary)] font-semibold text-white"
                        : isToday
                        ? "border border-[var(--brand-primary)] text-[var(--brand-primary)] font-medium hover:bg-[var(--brand-soft)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    {cell.getDate()}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onChange(todayIso);
                  setOpen(false);
                }}
              >
                Today
              </Button>
              {clearable && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    onChange("");
                    setOpen(false);
                  }}
                >
                  Clear
                </Button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
