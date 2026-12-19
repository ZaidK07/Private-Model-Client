import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2 } from "lucide-react";

export type ButtonVariant =
  | "primary"
  | "brand"
  | "secondary"
  | "outline"
  | "brand-outline"
  | "ghost"
  | "warning"
  | "danger"
  | "danger-outline";

export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  pill?: boolean;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--accent-green)] text-white hover:bg-[var(--accent-green-dark)] border border-[var(--accent-green)] hover:border-[var(--accent-green-dark)] shadow-[var(--shadow-sm)]",
  brand:
    "bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-active)] border border-[var(--brand-primary)] hover:border-[var(--brand-active)] shadow-[var(--shadow-sm)]",
  secondary:
    "bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-input)]",
  outline:
    "bg-[var(--bg-surface)] text-[var(--accent-success)] hover:bg-[var(--accent-success-soft)] border border-[var(--accent-success)]/70",
  "brand-outline":
    "bg-[var(--bg-surface)] text-[var(--brand-text)] hover:bg-[var(--brand-soft)] border border-[var(--brand-text)]/60",
  ghost:
    "bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] border border-transparent",
  warning:
    "bg-[var(--accent-warning-solid)] text-white hover:opacity-90 border border-[var(--accent-warning-solid)] shadow-[var(--shadow-sm)]",
  danger:
    "bg-[var(--accent-danger-solid)] text-white hover:opacity-90 border border-transparent shadow-[var(--shadow-sm)]",
  "danger-outline":
    "bg-[var(--bg-surface)] text-[var(--accent-danger)] hover:bg-[var(--accent-danger-soft)] border border-[var(--accent-danger)]",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-8 px-3.5 text-xs gap-1.5",
  md: "h-9 px-4 text-[13px] gap-2",
  lg: "h-11 px-5 text-sm gap-2",
};

export function Button({
  variant = "primary",
  size = "md",
  pill = true,
  loading = false,
  leftIcon,
  rightIcon,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-medium transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)] ${
        pill ? "rounded-full" : "rounded-md"
      } ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin shrink-0" /> : leftIcon}
      {children}
      {!loading && rightIcon}
    </button>
  );
}
