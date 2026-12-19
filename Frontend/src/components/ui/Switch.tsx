export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  showStateLabel?: boolean;
  disabled?: boolean;
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  showStateLabel = false,
  disabled = false,
}: SwitchProps) {
  return (
    <label
      className={`inline-flex items-center gap-2.5 select-none ${
        disabled ? "opacity-55 cursor-not-allowed" : "cursor-pointer"
      }`}
    >
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className={`relative inline-flex h-6 w-12 shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
          checked ? "bg-[var(--brand-primary)]" : "bg-[var(--switch-track-off)]"
        }`}
      >
        <span
          className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.18)] transition-transform duration-200 ${
            checked ? "translate-x-6.5" : "translate-x-1"
          }`}
        />
      </button>
      {showStateLabel && (
        <span className="min-w-6 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
          {checked ? "ON" : "OFF"}
        </span>
      )}
      {(label || description) && (
        <span className="flex flex-col">
          {label && <span className="text-sm font-normal text-[var(--text-primary)]">{label}</span>}
          {description && <span className="text-xs text-[var(--text-muted)]">{description}</span>}
        </span>
      )}
    </label>
  );
}
