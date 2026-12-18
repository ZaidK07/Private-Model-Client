import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { ButtonVariant } from "./Button";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: ReactNode;
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "bg-[var(--accent-green)] text-white hover:bg-[var(--accent-green-dark)]",
  brand: "bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-active)]",
  secondary:
    "bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-input)]",
  outline:
    "bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] border border-[var(--border-strong)]",
  "brand-outline":
    "bg-[var(--bg-surface)] text-[var(--brand-primary)] hover:bg-[var(--brand-soft)] border border-[var(--brand-primary)]",
  ghost:
    "bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]",
  warning:
    "bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] hover:opacity-85",
  danger: "bg-[var(--accent-danger-soft)] text-[var(--accent-danger)] hover:opacity-85",
  "danger-outline":
    "bg-[var(--bg-surface)] text-[var(--accent-danger)] hover:bg-[var(--accent-danger-soft)] border border-[var(--accent-danger)]",
};

const SIZE_CLASSES = {
  sm: "h-7 w-7",
  md: "h-9 w-9",
  lg: "h-10 w-10",
};

export function IconButton({
  label,
  icon,
  variant = "ghost",
  size = "md",
  className = "",
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center rounded-full transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {icon}
    </button>
  );
}
