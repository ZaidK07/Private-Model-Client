import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/shared/AppShell";
import { ToastContainer } from "@/components/ui";
import { AgentsPage } from "@/features/agents/AgentsPage";
import { LoginPage, RegisterPage } from "@/features/auth/AuthPages";
import { ChatPage } from "@/features/chat/ChatPage";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { ResearchJobsPage } from "@/features/deep-research/ResearchJobsPage";
import { ResearchLogsPage } from "@/features/deep-research/ResearchLogsPage";
import { ResearchReportsPage } from "@/features/deep-research/ResearchReportsPage";
import { ResearchReportViewerPage } from "@/features/deep-research/ResearchReportViewerPage";
import { MemoryPage } from "@/features/memory/MemoryPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { UsagePage } from "@/features/usage/UsagePage";
import { useAuthStore } from "@/stores/authStore";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
});

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const accessToken = useAuthStore((s) => s.accessToken);
  if (!accessToken) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function GuestOnlyRoute({
  children,
  preserveSubmitRedirect = false,
}: {
  children: React.ReactNode;
  preserveSubmitRedirect?: boolean;
}) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const [wasAuthenticatedOnMount] = useState(() => Boolean(useAuthStore.getState().accessToken));
  if (preserveSubmitRedirect ? wasAuthenticatedOnMount : accessToken) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

export function App() {
  const displayName = useAuthStore((s) => s.account?.display_name);

  useEffect(() => {
    document.title = displayName?.trim() || "PMC — Private Model Client";
  }, [displayName]);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route
            path="/login"
            element={
              <GuestOnlyRoute>
                <LoginPage />
              </GuestOnlyRoute>
            }
          />
          <Route
            path="/register"
            element={
              <GuestOnlyRoute preserveSubmitRedirect>
                <RegisterPage />
              </GuestOnlyRoute>
            }
          />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <AppShell>
                  <DashboardPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/chat"
            element={
              <ProtectedRoute>
                <AppShell>
                  <ChatPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/chat/:chatId"
            element={
              <ProtectedRoute>
                <AppShell>
                  <ChatPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/agents"
            element={
              <ProtectedRoute>
                <AppShell>
                  <AgentsPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/memory"
            element={
              <ProtectedRoute>
                <AppShell>
                  <MemoryPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/research"
            element={
              <ProtectedRoute>
                <AppShell>
                  <ResearchJobsPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/research/reports"
            element={
              <ProtectedRoute>
                <AppShell>
                  <ResearchReportsPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/research/reports/:jobId"
            element={
              <ProtectedRoute>
                <AppShell>
                  <ResearchReportViewerPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/research/logs"
            element={
              <ProtectedRoute>
                <AppShell>
                  <ResearchLogsPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/research/:jobId"
            element={
              <ProtectedRoute>
                <AppShell>
                  <ResearchJobsPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/usage"
            element={
              <ProtectedRoute>
                <AppShell>
                  <UsagePage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute>
                <AppShell>
                  <SettingsPage />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
      <ToastContainer />
    </QueryClientProvider>
  );
}

export default App;
