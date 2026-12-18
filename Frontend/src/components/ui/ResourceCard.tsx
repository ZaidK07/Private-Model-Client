import type { ReactNode } from "react";
import { Card, CardBody } from "./Card";

export interface ResourceCardProps {
  /** Primary title (truncated cleanly on narrow widths so card shape never shifts). */
  title: ReactNode;
  /** Optional inline pills or code tags rendered alongside the title. */
  badges?: ReactNode;
  /** Single-line summary or endpoint URL, always truncated with hover tooltip. */
  subtitle?: string;
  /** Optional non-truncating suffix pinned after the subtitle (e.g. "+46 more"). */
  subtitleSuffix?: string;
  /** Full native tooltip string when subtitle is truncated. */
  subtitleTitle?: string;
  /** Right-aligned action controls pinned to the trailing edge. */
  actions?: ReactNode;
  /** Elevation hover state on the card surface. */
  hoverable?: boolean;
  /** Optional additional class names on the outer Card. */
  className?: string;
}

/**
 * Consistent horizontal entity card whose height and right-aligned action strip
 * stay invariant regardless of label length, URL length, or model count.
 */
export function ResourceCard({
  title,
  badges,
  subtitle,
  subtitleSuffix,
  subtitleTitle,
  actions,
  hoverable = true,
  className,
}: ResourceCardProps) {
  return (
    <Card hoverable={hoverable} className={className}>
      <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[15px] font-medium text-[var(--text-heading)]">
              {title}
            </span>
            {badges && <div className="flex shrink-0 items-center gap-2">{badges}</div>}
          </div>
          {(subtitle !== undefined || subtitleSuffix) && (
            <div className="flex min-w-0 items-center gap-1.5 text-xs leading-5 text-[var(--text-muted)]">
              <span title={subtitleTitle ?? subtitle} className="truncate">
                {subtitle || "\u00A0"}
              </span>
              {subtitleSuffix && (
                <span className="shrink-0 font-medium text-[var(--text-secondary)]">
                  {subtitleSuffix}
                </span>
              )}
            </div>
          )}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-3">{actions}</div>}
      </CardBody>
    </Card>
  );
}
