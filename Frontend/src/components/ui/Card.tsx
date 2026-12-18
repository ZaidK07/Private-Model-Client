import type { HTMLAttributes, ReactNode } from "react";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  hoverable?: boolean;
}

export function Card({ className = "", hoverable = false, children, ...rest }: CardProps) {
  return (
    <div
      className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)] ${
        hoverable
          ? "transition-all duration-150 hover:shadow-[var(--shadow-md)] hover:-translate-y-0.5 hover:border-[var(--brand-primary)]/35"
          : ""
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-5 py-4 ${className}`}
    >
      {children}
    </div>
  );
}

export function CardTitle({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <h3 className={`text-[15px] font-medium text-[var(--text-heading)] ${className}`}>{children}</h3>
  );
}

export function CardDescription({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <p className={`text-xs text-[var(--text-muted)] mt-0.5 ${className}`}>{children}</p>;
}

export function CardBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`px-5 py-4 ${className}`}>{children}</div>;
}

export function CardFooter({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-5 py-3 rounded-b-xl ${className}`}
    >
      {children}
    </div>
  );
}
