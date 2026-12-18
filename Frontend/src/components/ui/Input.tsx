import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leftAdornment?: ReactNode;
  rightAdornment?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, leftAdornment, rightAdornment, className = "", id, ...rest },
  ref
) {
  const inputId = id ?? (label ? `pmc-input-${label.toLowerCase().replace(/\s+/g, "-")}` : undefined);
  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={inputId} className="text-xs font-semibold text-[var(--text-secondary)]">
          {label}
        </label>
      )}
      <div
        className={`flex items-center gap-2 rounded-xl border bg-[var(--bg-surface)] px-3 transition-colors focus-within:border-[var(--brand-primary)] ${
          error ? "border-[var(--accent-danger)]" : "border-[var(--border-strong)]"
        }`}
      >
        {leftAdornment && <span className="text-[var(--text-muted)] shrink-0">{leftAdornment}</span>}
        <input
          ref={ref}
          id={inputId}
          className={`h-10 w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:opacity-50 ${className}`}
          {...rest}
        />
        {rightAdornment && (
          <span className="text-[var(--text-muted)] shrink-0">{rightAdornment}</span>
        )}
      </div>
      {error && <span className="text-xs text-[var(--accent-danger)]">{error}</span>}
      {!error && hint && <span className="text-xs text-[var(--text-muted)]">{hint}</span>}
    </div>
  );
});
