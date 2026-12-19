import { useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Bot,
  Brain,
  FileText,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Settings,
  Sun,
  Telescope,
} from "lucide-react";
import { Avatar, BrandLogo, Button, ConfirmDialog } from "@/components/ui";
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
    heading: "Deep Research",
    items: [
      { to: "/research", label: "Research Jobs", icon: Telescope },
      { to: "/research/reports", label: "Reports", icon: FileText },
      { to: "/research/logs", label: "Logs", icon: ScrollText },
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
  const { pathname } = useLocation();
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const isNavItemActive = (to: string): boolean => {
    if (to === "/research") {
      return (
        pathname === "/research" ||
        (pathname.startsWith("/research/") &&
          !pathname.startsWith("/research/reports") &&
          !pathname.startsWith("/research/logs"))
      );
    }
    return pathname === to || pathname.startsWith(`${to}/`);
  };

  const handleLogout = async () => {
    setLoggingOut(true);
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
      setLoggingOut(false);
      setLogoutOpen(false);
      clearSession();
      navigate("/login");
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
      {/* Cobalt-Blue Primary Sidebar matching sample .sidebarLinksWrap */}
      <aside
        className={`relative flex flex-col border-r border-[var(--border-subtle)] bg-[var(--sidebar-bg)] text-[var(--brand-nav-text)] transition-all duration-300 ease-in-out shrink-0 select-none ${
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
              <BrandLogo variant="sidebar" />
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
              className="!h-7 !w-7 !p-0 shrink-0 !text-[var(--brand-nav-text)] hover:!bg-white/15 hover:!text-white"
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
                <div className="border-t border-[var(--sidebar-border)] px-4 pt-3.5 pb-2 text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[var(--brand-nav-label)]">
                  {group.heading}
                </div>
              ) : (
                <div className="mx-3 my-2 border-t border-[var(--sidebar-border)]" />
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isNavItemActive(item.to);
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      title={!sidebarOpen ? item.label : undefined}
                      className={`group relative flex items-center text-[13.5px] transition-colors ${
                        sidebarOpen ? "gap-2.5 px-4 py-2.5" : "justify-center px-2 py-3"
                      } ${
                        active
                          ? "bg-[var(--sidebar-active-bg)] text-white font-medium border-r-[3px] border-r-[var(--accent-success)]"
                          : "text-[var(--brand-nav-text)] font-normal hover:bg-[var(--sidebar-active-bg)] hover:text-white"
                      }`}
                    >
                      <Icon
                        className={`h-[17px] w-[17px] shrink-0 transition-colors ${
                          active
                            ? "text-white"
                            : "text-[var(--brand-nav-icon)] group-hover:text-white"
                        }`}
                      />
                      {sidebarOpen && <span className="truncate">{item.label}</span>}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom User Profile Bar */}
        <div className="border-t border-[var(--sidebar-border)] p-2.5 bg-[var(--sidebar-footer-bg)]">
          <div
            className={`flex items-center ${
              sidebarOpen ? "justify-between gap-1.5 px-2 py-1.5" : "flex-col gap-2 py-1"
            } rounded-md bg-[var(--sidebar-card-bg)]`}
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
                className="!h-7 !w-7 !p-0 !text-[var(--brand-nav-text)] hover:!bg-white/15 hover:!text-white"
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
                onClick={() => setLogoutOpen(true)}
                className="!h-7 !w-7 !p-0 !text-[var(--brand-nav-text)] hover:!bg-white/15 hover:!text-white"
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

      <ConfirmDialog
        open={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        onConfirm={() => void handleLogout()}
        title="Sign out?"
        description="Are you sure you want to sign out of your account on this device? You'll need to log in again to access your chats, memory, and settings."
        confirmLabel="Sign Out"
        tone="warning"
        loading={loggingOut}
      />
    </div>
  );
}
