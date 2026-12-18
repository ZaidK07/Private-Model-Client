import type { ReactNode } from "react";

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
  sticky?: boolean;
}

export function PageHeader({
  title,
  subtitle,
  leading,
  actions,
  tabs,
  sticky = true,
}: PageHeaderProps) {
  if (tabs) {
    return (
      <header
        className={`border-b border-[var(--border-header)] bg-[var(--bg-surface)] px-6 ${
          sticky ? "sticky top-0 z-20" : ""
        }`}
      >
        <div className="flex flex-wrap items-end justify-between gap-4 pt-3">
          <div className="flex flex-wrap items-end gap-7 min-w-0">
            <div className="flex items-center gap-3 pb-3 min-w-0">
              {leading}
              <h1 className="truncate text-[18px] font-medium text-[var(--text-heading)] leading-none">
                {title}
              </h1>
            </div>
            <div className="-mb-px">{tabs}</div>
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2.5 pb-2.5 shrink-0">{actions}</div>
          )}
        </div>
      </header>
    );
  }

  return (
    <header
      className={`border-b border-[var(--border-header)] bg-[var(--bg-surface)] px-6 ${
        sticky ? "sticky top-0 z-20" : ""
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
        <div className="flex items-center gap-3 min-w-0">
          {leading}
          <div className="min-w-0">
            <h1 className="truncate text-[20px] font-medium text-[var(--text-heading)] leading-tight">
              {title}
            </h1>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">{subtitle}</p>
            )}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
      </div>
    </header>
  );
}
