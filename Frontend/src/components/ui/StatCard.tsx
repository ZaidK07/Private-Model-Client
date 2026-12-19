import type { ReactNode } from "react";
import { Card, CardBody } from "./Card";

export type StatTone = "brand" | "success" | "warning" | "neutral";

const ICON_TONE_CLASSES: Record<StatTone, string> = {
  brand: "bg-[var(--brand-primary)] text-white",
  success: "bg-[var(--accent-green)] text-white",
  warning: "bg-[var(--accent-warning-solid)] text-white",
  neutral: "bg-[var(--neutral-badge-bg)] text-[var(--neutral-badge-fg)]",
};

export interface StatCardProps {
  label: string;
  value: string | number;
  icon: ReactNode;
  tone?: StatTone;
  hint?: string;
}

export function StatCard({ label, value, icon, tone = "brand", hint }: StatCardProps) {
  const valueStr = String(value);
  const valueSizeClass = valueStr.length > 10 ? "text-[15px] leading-7" : "text-xl leading-7";

  return (
    <Card hoverable className="h-full">
      <div className="flex h-full items-center gap-3 px-4 py-4">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg shadow-[var(--shadow-sm)] ${ICON_TONE_CLASSES[tone]}`}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-[var(--text-muted)]">{label}</p>
          <p
            title={valueStr}
            className={`truncate font-semibold text-[var(--text-heading)] tabular-nums ${valueSizeClass}`}
          >
            {value}
          </p>
          {hint && <p className="truncate text-[11px] text-[var(--text-placeholder)]">{hint}</p>}
        </div>
      </div>
    </Card>
  );
}

export interface SummaryDetailItem {
  label: string;
  value: ReactNode;
}

export function SummaryCard({
  highlightLabel,
  highlightValue,
  details,
  footer,
}: {
  highlightLabel: string;
  highlightValue: ReactNode;
  details: SummaryDetailItem[];
  footer?: ReactNode;
}) {
  return (
    <Card className="sticky top-5">
      <CardBody className="space-y-3">
        <div className="rounded-lg bg-[var(--bg-summary-tint)] px-3 py-4 text-center">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-placeholder)] mb-1">
            {highlightLabel}
          </span>
          <span className="text-[22px] font-bold text-[var(--accent-success)] tabular-nums">
            {highlightValue}
          </span>
        </div>

        <div>
          {details.map((row, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] py-2.5 text-[13px] last:border-b-0 last:pb-0"
            >
              <span className="text-[var(--text-placeholder)]">{row.label}</span>
              <span className="font-semibold text-[var(--text-heading)] text-right truncate max-w-[60%]">
                {row.value}
              </span>
            </div>
          ))}
        </div>

        {footer && <div className="pt-2 border-t border-[var(--border-subtle)]">{footer}</div>}
      </CardBody>
    </Card>
  );
}
