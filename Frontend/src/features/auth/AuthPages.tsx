import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Lock, Mail, User } from "lucide-react";
import { Alert, Button, Card, CardBody, Input } from "@/components/ui";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import type { AuthTokenResponse } from "@/types/api";

function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--brand-primary)] text-white text-lg font-bold shadow-[var(--shadow-md)]">
            P
          </div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">{title}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{subtitle}</p>
        </div>
        <Card>
          <CardBody className="p-6">{children}</CardBody>
        </Card>
      </div>
    </div>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const resp = await apiFetch<AuthTokenResponse>("/auth/login", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ email, password }),
      });
      setSession(resp);
      navigate("/chat");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to sign in.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Sign in to PMC" subtitle="Private, tenant-isolated AI workspace">
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <Input
          label="Email"
          type="email"
          required
          placeholder="you@company.com"
          leftAdornment={<Mail className="h-4 w-4" />}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Input
          label="Password"
          type="password"
          required
          placeholder="••••••••••••"
          leftAdornment={<Lock className="h-4 w-4" />}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" className="w-full" size="lg" loading={loading}>
          Sign in
        </Button>
        <p className="text-center text-xs text-[var(--text-muted)]">
          New to this PMC instance?{" "}
          <Link to="/register" className="font-semibold text-[var(--brand-primary)] hover:underline">
            Create an account
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const resp = await apiFetch<AuthTokenResponse>("/auth/register", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ display_name: displayName, email, password }),
      });
      setSession(resp);
      navigate("/settings");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to register.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Create your PMC account" subtitle="Your API keys & chats stay strictly isolated">
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <Input
          label="Display name"
          required
          placeholder="Alex Rivera"
          leftAdornment={<User className="h-4 w-4" />}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
        <Input
          label="Email"
          type="email"
          required
          placeholder="you@company.com"
          leftAdornment={<Mail className="h-4 w-4" />}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Input
          label="Password"
          type="password"
          required
          minLength={8}
          hint="Minimum 8 characters, stored hashed with Argon2id"
          leftAdornment={<Lock className="h-4 w-4" />}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" className="w-full" size="lg" loading={loading}>
          Create account
        </Button>
        <p className="text-center text-xs text-[var(--text-muted)]">
          Already have an account?{" "}
          <Link to="/login" className="font-semibold text-[var(--brand-primary)] hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
