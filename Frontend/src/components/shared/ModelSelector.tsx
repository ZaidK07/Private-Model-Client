import { Select } from "@/components/ui";
import { getProviderEnabledModels, getUniqueModelDisplayMap } from "@/lib/providerModels";
import type { ProviderConfig } from "@/types/api";

export function ModelSelector({
  providers,
  providerId,
  modelId,
  onChange,
}: {
  providers: ProviderConfig[];
  providerId: string;
  modelId: string;
  onChange: (providerId: string, modelId: string) => void;
}) {
  const enabled = providers
    .filter((p) => p.is_enabled)
    .map((p) => ({ provider: p, models: getProviderEnabledModels(p) }))
    .filter((entry) => entry.models.length > 0);
  const options = enabled.flatMap(({ provider: p, models }) => {
    const labelMap = getUniqueModelDisplayMap(models, p.model_display_names);
    return models.map((m) => ({
      value: `${p.id}::${m}`,
      label: labelMap[m] ?? m,
    }));
  });

  if (options.length === 0) {
    return (
      <span className="rounded-full bg-[var(--accent-warning-soft)] px-3 py-1 text-xs font-medium text-[var(--accent-warning)]">
        Enable models in Settings to chat
      </span>
    );
  }

  const currentVal =
    providerId && modelId && options.some((o) => o.value === `${providerId}::${modelId}`)
      ? `${providerId}::${modelId}`
      : options[0].value;

  return (
    <div className="min-w-0 max-w-64 sm:max-w-72">
      <Select
        pill
        options={options}
        value={currentVal}
        className="!h-8 !border-[var(--brand-text)]/20 !bg-[var(--model-pill-bg)] hover:!bg-[var(--model-pill-hover)] !px-3 !text-xs font-medium"
        onChange={(e) => {
          const [pid, mid] = e.target.value.split("::");
          if (pid && mid) onChange(pid, mid);
        }}
      />
    </div>
  );
}
