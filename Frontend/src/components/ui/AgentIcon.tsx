import {
  Bot,
  Brain,
  Briefcase,
  Code2,
  Cpu,
  Database,
  FileSearch,
  Globe,
  Shield,
  Sparkles,
  Terminal,
  Zap,
  type LucideIcon,
} from "lucide-react";

export const AGENT_ICON_MAP: Record<string, { label: string; icon: LucideIcon }> = {
  bot: { label: "Assistant", icon: Bot },
  sparkles: { label: "Creative", icon: Sparkles },
  code: { label: "Developer", icon: Code2 },
  globe: { label: "Web Research", icon: Globe },
  search: { label: "Analyst", icon: FileSearch },
  database: { label: "Knowledge", icon: Database },
  terminal: { label: "DevOps", icon: Terminal },
  brain: { label: "Reasoning", icon: Brain },
  briefcase: { label: "Operations", icon: Briefcase },
  zap: { label: "Fast Task", icon: Zap },
  shield: { label: "Security", icon: Shield },
  cpu: { label: "Compute", icon: Cpu },
};

export const AGENT_ICON_KEYS = Object.keys(AGENT_ICON_MAP);

export function AgentIcon({
  name,
  className = "h-5 w-5",
}: {
  name?: string | null;
  className?: string;
}) {
  const entry = name ? AGENT_ICON_MAP[name] : undefined;
  const Icon = entry?.icon ?? Bot;
  return <Icon className={className} />;
}

export function AgentIconPicker({
  label = "Icon",
  value,
  onChange,
}: {
  label?: string;
  value: string;
  onChange: (key: string) => void;
}) {
  const selectedKey = AGENT_ICON_MAP[value] ? value : "bot";

  return (
    <div className="flex flex-col gap-1.5">
      {label && <span className="text-xs font-medium text-[var(--text-secondary)]">{label}</span>}
      <div className="grid grid-cols-6 gap-1.5">
        {AGENT_ICON_KEYS.map((key) => {
          const item = AGENT_ICON_MAP[key];
          const Icon = item.icon;
          const active = key === selectedKey;
          return (
            <button
              key={key}
              type="button"
              title={item.label}
              onClick={() => onChange(key)}
              className={`flex h-9 items-center justify-center rounded-md border transition-all cursor-pointer ${
                active
                  ? "border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/15"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-heading)]"
              }`}
            >
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
