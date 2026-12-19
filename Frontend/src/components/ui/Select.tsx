import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
}

export interface SelectProps {
  label?: string;
  hint?: string;
  error?: string;
  pill?: boolean;
  searchable?: boolean;
  placeholder?: string;
  disabled?: boolean;
  value?: string;
  options: SelectOption[];
  onValueChange?: (value: string) => void;
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void;
  className?: string;
  id?: string;
}

export function Select({
  label,
  hint,
  error,
  pill = false,
  searchable,
  placeholder = "Select an option...",
  disabled = false,
  value = "",
  options,
  onValueChange,
  onChange,
  className = "",
  id,
}: SelectProps) {
  const autoId = useId();
  const selectId = id ?? (label ? `pmc-select-${label.toLowerCase().replace(/\s+/g, "-")}-${autoId}` : autoId);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; flip: boolean }>({
    top: 0,
    left: 0,
    width: 240,
    flip: false,
  });

  const showSearch = searchable ?? options.length > 6;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.description ?? "").toLowerCase().includes(q)
    );
  }, [options, query]);

  const selectedOption = options.find((o) => o.value === value);

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const flip = spaceBelow < 240 && rect.top > 240;
    setCoords({
      top: flip ? rect.top - 6 : rect.bottom + 6,
      left: rect.left,
      width: Math.min(Math.max(rect.width, 260), window.innerWidth - rect.left - 16),
      flip,
    });
  };

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(-1);
      return;
    }
    updatePosition();
    const idx = filtered.findIndex((o) => o.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);

    if (showSearch) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }

    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const onWindowChange = () => updatePosition();
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", onDocMouseDown);
    window.addEventListener("resize", onWindowChange);
    window.addEventListener("scroll", onWindowChange, true);
    window.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      window.removeEventListener("resize", onWindowChange);
      window.removeEventListener("scroll", onWindowChange, true);
      window.removeEventListener("keydown", onEscape);
    };
  }, [open, showSearch, value, filtered.length]);

  const emitSelect = (nextValue: string) => {
    onValueChange?.(nextValue);
    if (onChange) {
      const synthetic = {
        target: { value: nextValue },
        currentTarget: { value: nextValue },
      } as unknown as ChangeEvent<HTMLSelectElement>;
      onChange(synthetic);
    }
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1 < filtered.length ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 >= 0 ? prev - 1 : Math.max(0, filtered.length - 1)));
    } else if (e.key === "Enter" && activeIndex >= 0 && filtered[activeIndex]) {
      e.preventDefault();
      emitSelect(filtered[activeIndex].value);
    }
  };

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={selectId} className="text-xs font-medium text-[var(--text-secondary)]">
          {label}
        </label>
      )}

      <button
        ref={triggerRef}
        id={selectId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={onKeyDown}
        className={`flex h-9.5 w-full items-center justify-between gap-2 border bg-[var(--bg-surface)] px-3 text-left text-[13px] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          pill ? "rounded-full" : "rounded-md"
        } ${
          open
            ? "border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/12"
            : error
            ? "border-[var(--accent-danger)]"
            : "border-[var(--border-input)] hover:border-[var(--border-strong)]"
        } ${className}`}
      >
        <span
          className={`truncate ${
            selectedOption ? "text-[var(--text-primary)]" : "text-[var(--text-placeholder)]"
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-150 ${
            open ? "rotate-180 text-[var(--brand-text)]" : ""
          }`}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              position: "fixed",
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              top: coords.flip ? undefined : `${coords.top}px`,
              bottom: coords.flip ? `${window.innerHeight - coords.top}px` : undefined,
            }}
            className="z-[1300] overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-lg)]"
          >
            {showSearch && (
              <div className="border-b border-[var(--border-subtle)] p-2 bg-[var(--bg-subtle)]/50">
                <div className="flex items-center gap-2 rounded-md border border-[var(--border-input)] bg-[var(--bg-surface)] px-2.5 focus-within:border-[var(--brand-primary)]">
                  <Search className="h-3.5 w-3.5 text-[var(--text-placeholder)] shrink-0" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setActiveIndex(0);
                    }}
                    onKeyDown={onKeyDown}
                    placeholder="Filter options..."
                    className="h-8 w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="max-h-60 overflow-y-auto py-1">
              {filtered.length === 0 ? (
                <div className="px-3.5 py-3 text-center text-xs text-[var(--text-muted)]">
                  No matching options
                </div>
              ) : (
                filtered.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === activeIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => emitSelect(opt.value)}
                      className={`flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-[13px] transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-[var(--brand-soft)] font-medium text-[var(--brand-text)]"
                          : isHighlighted
                          ? "bg-[var(--bg-subtle)] text-[var(--text-heading)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{opt.label}</span>
                        {opt.description && (
                          <span className="block truncate text-[11px] text-[var(--text-muted)]">
                            {opt.description}
                          </span>
                        )}
                      </span>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--brand-text)]" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}

      {error && <span className="text-xs text-[var(--accent-danger)]">{error}</span>}
      {!error && hint && <span className="text-xs text-[var(--text-muted)]">{hint}</span>}
    </div>
  );
}
