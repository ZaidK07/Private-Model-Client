import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

export type AlertTone = "info" | "success" | "warning" | "danger";

const TONE_MAP: Record<AlertTone, { classes: string; icon: ReactNode }> = {
  info: {
    classes: "bg-[var(--brand-soft)] text-[var(--brand-primary)] border-[var(--brand-primary)]/20",
    icon: <Info className="h-4 w-4 shrink-0 mt-0.5" />,
  },
  success: {
    classes:
      "bg-[var(--accent-success-soft)] text-[var(--accent-success)] border-[var(--accent-success)]/20",
    icon: <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />,
  },
  warning: {
    classes:
      "bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border-[var(--accent-warning)]/25",
    icon: <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />,
  },
  danger: {
    classes:
      "bg-[var(--accent-danger-soft)] text-[var(--accent-danger)] border-[var(--accent-danger)]/25",
    icon: <XCircle className="h-4 w-4 shrink-0 mt-0.5" />,
  },
};

export function Alert({
  tone = "info",
  title,
  children,
  className = "",
}: {
  tone?: AlertTone;
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  const cfg = TONE_MAP[tone];
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${cfg.classes} ${className}`}>
      {cfg.icon}
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        <div className={title ? "mt-0.5 opacity-90" : ""}>{children}</div>
      </div>
    </div>
  );
}
