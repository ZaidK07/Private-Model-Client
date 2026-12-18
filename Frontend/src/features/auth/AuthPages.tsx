import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, EyeOff, Lock, Mail, User } from "lucide-react";
import { Alert, Button, Card, CardBody, IconButton, Input } from "@/components/ui";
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
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col justify-between bg-[var(--bg-canvas)] px-4 py-10">
      <div className="flex-1 flex items-center justify-center">
        <div className="w-full max-w-[440px]">
          <Card className="shadow-[var(--shadow-md)]">
            <CardBody className="p-8 space-y-6">
              <div className="flex flex-col items-center text-center">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--brand-primary)] text-white text-xl font-bold shadow-[var(--shadow-sm)]">
                  P
                </div>
                <h1 className="text-[26px] font-medium tracking-tight text-[var(--text-heading)]">
                  {title}
                </h1>
                <p className="mt-1.5 text-[13px] text-[var(--text-muted)]">{subtitle}</p>
              </div>
              {children}
            </CardBody>
          </Card>
        </div>
      </div>

      <p className="mt-6 text-center text-xs text-[var(--text-muted)]">
        PMC Workspace · Encrypted BYOK keys &amp; per-account isolated sessions
      </p>
    </div>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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
      navigate("/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to sign in.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Let's Get Started"
      subtitle="Sign in to access your private models, agents, and memory."
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <Input
          label="Email Address"
          type="email"
          required
          placeholder="you@company.com"
          leftAdornment={<Mail className="h-4 w-4" />}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Input
          label="Password"
          type={showPassword ? "text" : "password"}
          required
          placeholder="Password"
          leftAdornment={<Lock className="h-4 w-4" />}
          rightAdornment={
            <IconButton
              label={showPassword ? "Hide password" : "Show password"}
              size="sm"
              icon={showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              onClick={() => setShowPassword((v) => !v)}
            />
          }
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" className="w-full !mt-5" size="lg" loading={loading}>
          Log In
        </Button>
        <p className="pt-2 text-center text-xs text-[var(--text-muted)]">
          New to this workspace?{" "}
          <Link
            to="/register"
            className="font-medium text-[var(--brand-primary)] hover:text-[var(--brand-active)] hover:underline"
          >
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
  const [showPassword, setShowPassword] = useState(false);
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
    <AuthShell
      title="Create Account"
      subtitle="Set up your isolated personal workspace in seconds."
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <Input
          label="Full Name"
          required
          placeholder="Alex Rivera"
          leftAdornment={<User className="h-4 w-4" />}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
        <Input
          label="Email Address"
          type="email"
          required
          placeholder="you@company.com"
          leftAdornment={<Mail className="h-4 w-4" />}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Input
          label="Password"
          type={showPassword ? "text" : "password"}
          required
          minLength={8}
          hint="Minimum 8 characters, secured with Argon2id"
          leftAdornment={<Lock className="h-4 w-4" />}
          rightAdornment={
            <IconButton
              label={showPassword ? "Hide password" : "Show password"}
              size="sm"
              icon={showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              onClick={() => setShowPassword((v) => !v)}
            />
          }
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" className="w-full !mt-5" size="lg" loading={loading}>
          Get Started
        </Button>
        <p className="pt-2 text-center text-xs text-[var(--text-muted)]">
          Already have an account?{" "}
          <Link
            to="/login"
            className="font-medium text-[var(--brand-primary)] hover:text-[var(--brand-active)] hover:underline"
          >
            Log In
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
