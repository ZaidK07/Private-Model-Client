import type { ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Bot,
  Brain,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { Avatar, IconButton } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";

const NAV_ITEMS = [
  { to: "/chat", label: "Chat", icon: MessageSquare },
  { to: "/agents", label: "Agents", icon: Bot },
  { to: "/memory", label: "Memory & Knowledge", icon: Brain },
  { to: "/usage", label: "Usage", icon: BarChart3 },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({
  children,
  secondarySidebar,
}: {
  children: ReactNode;
  secondarySidebar?: ReactNode;
}) {
  const { account, refreshToken, clearSession } = useAuthStore();
  const { theme, toggleTheme, sidebarOpen, setSidebarOpen } = useUiStore();
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      if (refreshToken) {
        await apiFetch("/auth/logout", {
          method: "POST",
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
      }
    } catch {
      // ignore logout network errors
    } finally {
      clearSession();
      navigate("/login");
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Primary Navigation Rail */}
      <aside
        className={`flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-all duration-200 ${
          sidebarOpen ? "w-60" : "w-16"
        } shrink-0`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[var(--border-subtle)] px-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-primary)] text-white font-bold text-sm shadow-[var(--shadow-sm)]">
              P
            </div>
            {sidebarOpen && (
              <div className="min-w-0">
                <span className="block truncate text-sm font-bold tracking-tight">PMC</span>
                <span className="block truncate text-[10px] text-[var(--text-muted)]">
                  Private Model Client
                </span>
              </div>
            )}
          </div>
          <IconButton
            label="Toggle navigation"
            icon={<Menu className="h-4 w-4" />}
            size="sm"
            onClick={() => setSidebarOpen(!sidebarOpen)}
          />
        </div>

        <nav className="flex-1 space-y-1 p-2.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-[var(--brand-soft)] text-[var(--brand-primary)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  }`
                }
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                {sidebarOpen && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border-subtle)] p-2.5 space-y-2">
          {sidebarOpen && (
            <div className="flex items-center gap-1.5 rounded-xl bg-[var(--accent-success-soft)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--accent-success)]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Tenant Isolated Vault</span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-subtle)]/70 px-2.5 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <Avatar name={account?.display_name ?? "User"} size="sm" />
              {sidebarOpen && (
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {account?.display_name}
                  </p>
                  <p className="truncate text-[11px] text-[var(--text-muted)]">{account?.email}</p>
                </div>
              )}
            </div>
            {sidebarOpen && (
              <div className="flex items-center gap-0.5 shrink-0">
                <IconButton
                  label="Toggle theme"
                  size="sm"
                  icon={theme === "light" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
                  onClick={toggleTheme}
                />
                <IconButton
                  label="Sign out"
                  size="sm"
                  icon={<LogOut className="h-3.5 w-3.5" />}
                  onClick={handleLogout}
                />
              </div>
            )}
          </div>
        </div>
      </aside>

      {secondarySidebar}

      <main className="flex-1 min-w-0 h-full overflow-y-auto">{children}</main>
    </div>
  );
}
