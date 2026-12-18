import type { ReactNode } from "react";

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: string | number;
}

export interface TabsProps<T extends string> {
  items: TabItem<T>[];
  active: T;
  onChange: (id: T) => void;
  variant?: "underline" | "pill";
  className?: string;
}

export function Tabs<T extends string>({
  items,
  active,
  onChange,
  variant = "underline",
  className = "",
}: TabsProps<T>) {
  if (variant === "pill") {
    return (
      <div
        role="tablist"
        className={`inline-flex flex-wrap items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 ${className}`}
      >
        {items.map((item) => {
          const isActive = item.id === active;
          return (
            <button
              key={item.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={() => onChange(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                isActive
                  ? "bg-[var(--bg-surface)] text-[var(--brand-primary)] shadow-[var(--shadow-sm)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.badge !== undefined && (
                <span className="rounded-full bg-[var(--brand-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--brand-primary)]">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div role="tablist" className={`flex flex-wrap items-center gap-6 ${className}`}>
      {items.map((item) => {
        const isActive = item.id === active;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => onChange(item.id)}
            className={`relative inline-flex items-center gap-2 pb-3 pt-1 text-[13px] transition-colors cursor-pointer border-b-2 before:content-[''] before:absolute before:-left-3 before:top-1.5 before:h-4 before:w-px before:bg-[var(--border-subtle)] ${
              isActive
                ? "border-[var(--brand-primary)] font-medium text-[var(--brand-primary)]"
                : "border-transparent font-normal text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
