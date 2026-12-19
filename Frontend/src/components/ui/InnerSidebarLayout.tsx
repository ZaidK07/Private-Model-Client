import type { ReactNode } from "react";

export interface InnerSidebarSection<T extends string> {
  heading?: string;
  items: {
    id: T;
    label: string;
    icon?: ReactNode;
    badge?: string | number;
  }[];
}

export interface InnerSidebarLayoutProps<T extends string> {
  title: string;
  sections: InnerSidebarSection<T>[];
  active: T;
  onChange: (id: T) => void;
  footer?: ReactNode;
  children: ReactNode;
}

export function InnerSidebarLayout<T extends string>({
  title,
  sections,
  active,
  onChange,
  footer,
  children,
}: InnerSidebarLayoutProps<T>) {
  return (
    <div className="flex min-h-full flex-col md:h-full md:flex-row md:overflow-hidden bg-[var(--bg-canvas)]">
      <aside className="w-full md:h-full md:w-60 md:min-w-60 shrink-0 border-b md:border-b-0 md:border-r border-[var(--border-inner)] bg-[var(--bg-surface)] flex flex-col">
        <div className="px-5 pt-6 pb-3">
          <h1 className="text-xl font-medium text-[var(--text-heading)]">{title}</h1>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-5">
          {sections.map((section, sIdx) => (
            <div key={sIdx} className="space-y-1">
              {section.heading && (
                <p className="px-2.5 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-placeholder)]">
                  {section.heading}
                </p>
              )}
              {section.items.map((item) => {
                const isActive = item.id === active;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChange(item.id)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] transition-colors cursor-pointer border-l-[3px] ${
                      isActive
                        ? "border-l-[var(--brand-primary)] bg-[var(--brand-soft-active)] font-medium text-[var(--brand-text)]"
                        : "border-l-transparent text-[var(--text-secondary)] hover:bg-[var(--brand-soft-hover)] hover:text-[var(--brand-text)]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      {item.icon && <span className="shrink-0 opacity-85">{item.icon}</span>}
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {footer && (
          <div className="border-t border-[var(--border-subtle)] p-4">{footer}</div>
        )}
      </aside>

      <div className="flex-1 min-w-0 md:h-full md:overflow-y-auto">{children}</div>
    </div>
  );
}
