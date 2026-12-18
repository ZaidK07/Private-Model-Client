import type { ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Bot,
  Brain,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
} from "lucide-react";
import { Avatar, Button } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";

const NAV_GROUPS = [
  {
    heading: "Workspace",
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/chat", label: "Conversations", icon: MessageSquare },
      { to: "/agents", label: "Agents Studio", icon: Bot },
      { to: "/memory", label: "Memory & RAG", icon: Brain },
    ],
  },
  {
    heading: "Configuration",
    items: [
      { to: "/usage", label: "Usage & Costs", icon: BarChart3 },
      { to: "/settings", label: "Settings", icon: Settings },
    ],
  },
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
    <div className="flex h-screen w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
      {/* Cobalt-Blue Primary Sidebar matching sample .sidebarLinksWrap */}
      <aside
        className={`relative flex flex-col bg-[var(--brand-primary)] text-[var(--brand-nav-text)] transition-all duration-300 ease-in-out shrink-0 select-none ${
          sidebarOpen ? "w-[224px]" : "w-[68px]"
        }`}
      >
        {/* Top Brand + Display Name + Contained Collapse Control */}
        <div className="px-3.5 py-4">
          <div
            className={`flex items-center ${
              sidebarOpen ? "justify-between gap-2" : "flex-col gap-2.5"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white text-[var(--brand-primary)] font-bold text-sm shadow-[var(--shadow-sm)]">
                P
              </div>
              {sidebarOpen && (
                <p className="truncate text-[14.5px] font-medium text-white leading-tight">
                  {account?.display_name ?? "PMC"}
                </p>
              )}
            </div>

            <Button
              variant="ghost"
              size="sm"
              pill
              aria-label="Toggle sidebar"
              title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="!h-7 !w-7 !p-0 shrink-0 !text-[#E1EEFA] hover:!bg-white/15 hover:!text-white"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>

        {/* Navigation Groups matching .sidebar-sub-heading + .navbar-nav */}
        <nav className="flex-1 overflow-y-auto pb-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.heading} className="mt-1">
              {sidebarOpen ? (
                <div className="border-t border-white/15 px-4 pt-3.5 pb-2 text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[var(--brand-nav-label)]">
                  {group.heading}
                </div>
              ) : (
                <div className="mx-3 my-2 border-t border-white/15" />
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      title={!sidebarOpen ? item.label : undefined}
                      className={({ isActive }) =>
                        `group relative flex items-center text-[13.5px] transition-colors ${
                          sidebarOpen ? "gap-2.5 px-4 py-2.5" : "justify-center px-2 py-3"
                        } ${
                          isActive
                            ? "bg-[var(--brand-deep)] text-white font-medium border-r-[3px] border-r-[var(--accent-green)]"
                            : "text-[var(--brand-nav-text)] font-normal hover:bg-[var(--brand-deep)] hover:text-white"
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={`h-[17px] w-[17px] shrink-0 transition-colors ${
                              isActive
                                ? "text-white"
                                : "text-[var(--brand-nav-icon)] group-hover:text-white"
                            }`}
                          />
                          {sidebarOpen && <span className="truncate">{item.label}</span>}
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom User Profile Bar */}
        <div className="border-t border-white/15 p-2.5 bg-[var(--brand-deep)]/50">
          <div
            className={`flex items-center ${
              sidebarOpen ? "justify-between gap-1.5 px-2 py-1.5" : "flex-col gap-2 py-1"
            } rounded-md bg-[var(--brand-deep)]/75`}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Avatar name={account?.display_name ?? "User"} size="sm" />
              {sidebarOpen && (
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-white">
                    {account?.display_name ?? "Account"}
                  </p>
                </div>
              )}
            </div>

            <div className={`flex items-center ${sidebarOpen ? "gap-1" : "flex-col gap-1"} shrink-0`}>
              <Button
                variant="ghost"
                size="sm"
                pill
                aria-label="Toggle theme"
                title="Toggle light/dark mode"
                onClick={toggleTheme}
                className="!h-7 !w-7 !p-0 !text-[#E1EEFA] hover:!bg-white/15 hover:!text-white"
              >
                {theme === "light" ? (
                  <Moon className="h-3.5 w-3.5" />
                ) : (
                  <Sun className="h-3.5 w-3.5" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                pill
                aria-label="Sign out"
                title="Sign out"
                onClick={handleLogout}
                className="!h-7 !w-7 !p-0 !text-[#E1EEFA] hover:!bg-white/15 hover:!text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </aside>

      {secondarySidebar}

      <main className="flex-1 min-w-0 h-full overflow-y-auto bg-[var(--bg-canvas)]">
        {children}
      </main>
    </div>
  );
}
