import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/shared/AppShell";
import { Card, CardBody, EmptyState, ToastContainer } from "@/components/ui";
import { LoginPage, RegisterPage } from "@/features/auth/AuthPages";
import { ChatPage } from "@/features/chat/ChatPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { useAuthStore } from "@/stores/authStore";
import { BarChart3, Bot, Brain } from "lucide-react";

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

function PhasePlaceholder({
  title,
  description,
  icon,
}: {
  title: string;
  description: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-4xl p-6">
      <Card>
        <CardBody>
          <EmptyState icon={icon} title={title} description={description} />
        </CardBody>
      </Card>
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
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
                  <PhasePlaceholder
                    icon={<Bot className="h-5 w-5" />}
                    title="Agents Studio (Phase 5)"
                    description="Custom personas, tool permissions, and Knowledge Bases arrive in Phase 5."
                  />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/memory"
            element={
              <ProtectedRoute>
                <AppShell>
                  <PhasePlaceholder
                    icon={<Brain className="h-5 w-5" />}
                    title="Living Memory & Knowledge (Phase 5)"
                    description="Gemini-style Markdown memory with chat citations and pgvector RAG arrive in Phase 5."
                  />
                </AppShell>
              </ProtectedRoute>
            }
          />
          <Route
            path="/usage"
            element={
              <ProtectedRoute>
                <AppShell>
                  <PhasePlaceholder
                    icon={<BarChart3 className="h-5 w-5" />}
                    title="Usage & Cost Dashboard (Phase 5)"
                    description="Token, latency, and cost analytics across models and providers arrive in Phase 5."
                  />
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
          <Route path="*" element={<Navigate to="/chat" replace />} />
        </Routes>
      </BrowserRouter>
      <ToastContainer />
    </QueryClientProvider>
  );
}

export default App;
