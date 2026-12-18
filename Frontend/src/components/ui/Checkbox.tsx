import { Check } from "lucide-react";
import type { ReactNode } from "react";

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  trailing?: ReactNode;
  card?: boolean;
  disabled?: boolean;
}

export function Checkbox({
  checked,
  onChange,
  label,
  description,
  trailing,
  card = false,
  disabled = false,
}: CheckboxProps) {
  return (
    <label
      className={`flex items-start gap-2.5 select-none transition-all ${
        disabled ? "opacity-55 cursor-not-allowed" : "cursor-pointer"
      } ${
        card
          ? `rounded-lg border p-3 ${
              checked
                ? "border-[var(--brand-primary)] bg-[var(--brand-soft)]/50"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]"
            }`
          : ""
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition-colors ${
          checked
            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
            : "border-[var(--border-input)] bg-[var(--bg-surface)] text-transparent"
        }`}
      >
        <Check className="h-3 w-3 stroke-[3]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium text-[var(--text-primary)]">{label}</span>
        {description && <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">{description}</span>}
      </span>
      {trailing && <span className="shrink-0">{trailing}</span>}
    </label>
  );
}
