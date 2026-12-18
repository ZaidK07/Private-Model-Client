import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  pill?: boolean;
  leftAdornment?: ReactNode;
  rightAdornment?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, pill = false, leftAdornment, rightAdornment, className = "", id, ...rest },
  ref
) {
  const inputId = id ?? (label ? `pmc-input-${label.toLowerCase().replace(/\s+/g, "-")}` : undefined);
  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={inputId} className="text-xs font-medium text-[var(--text-secondary)]">
          {label}
        </label>
      )}
      <div
        className={`flex items-center gap-2 border bg-[var(--bg-surface)] px-3 transition-all focus-within:border-[var(--brand-primary)] focus-within:ring-2 focus-within:ring-[var(--brand-primary)]/12 ${
          pill ? "rounded-full" : "rounded-md"
        } ${error ? "border-[var(--accent-danger)]" : "border-[var(--border-input)]"}`}
      >
        {leftAdornment && <span className="text-[var(--text-placeholder)] shrink-0">{leftAdornment}</span>}
        <input
          ref={ref}
          id={inputId}
          className={`h-9.5 w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:outline-none disabled:opacity-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${className}`}
          {...rest}
        />
        {rightAdornment && (
          <span className="text-[var(--text-placeholder)] shrink-0">{rightAdornment}</span>
        )}
      </div>
      {error && <span className="text-xs text-[var(--accent-danger)]">{error}</span>}
      {!error && hint && <span className="text-xs text-[var(--text-muted)]">{hint}</span>}
    </div>
  );
});
