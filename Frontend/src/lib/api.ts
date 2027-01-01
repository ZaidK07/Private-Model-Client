import { useAuthStore } from "@/stores/authStore";
import type { AuthTokenResponse } from "@/types/api";

const API_BASE = "/api/v1";

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = "error") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let refreshPromise: Promise<string | null> | null = null;

async function tryRefreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const { refreshToken, setSession, clearSession } = useAuthStore.getState();
  if (!refreshToken) return null;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        clearSession();
        return null;
      }
      const data = (await res.json()) as AuthTokenResponse;
      setSession(data);
      return data.access_token;
    } catch {
      clearSession();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth = false, headers: customHeaders, ...rest } = options;
  const makeHeaders = (token: string | null): Headers => {
    const h = new Headers(customHeaders);
    if (!h.has("Content-Type") && !(rest.body instanceof FormData)) {
      h.set("Content-Type", "application/json");
    }
    if (!skipAuth && token) {
      h.set("Authorization", `Bearer ${token}`);
    }
    return h;
  };

  let token = useAuthStore.getState().accessToken;
  let res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers: makeHeaders(token),
  });

  if (res.status === 401 && !skipAuth) {
    token = await tryRefreshAccessToken();
    if (token) {
      res = await fetch(`${API_BASE}${path}`, {
        ...rest,
        headers: makeHeaders(token),
      });
    }
  }

  if (!res.ok) {
    let detail = res.statusText || "Request failed";
    let code = "http_error";
    try {
      const body = (await res.json()) as { detail?: string; code?: string };
      if (body.detail) detail = body.detail;
      if (body.code) code = body.code;
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(detail, res.status, code);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export async function authorizedFetchRaw(
  path: string,
  options: RequestInit = {}
): Promise<Response> {
  let token = useAuthStore.getState().accessToken;
  const buildHeaders = (t: string | null) => {
    const h = new Headers(options.headers);
    if (t) h.set("Authorization", `Bearer ${t}`);
    return h;
  };
  let res = await fetch(`${API_BASE}${path}`, { ...options, headers: buildHeaders(token) });
  if (res.status === 401) {
    token = await tryRefreshAccessToken();
    if (token) {
      res = await fetch(`${API_BASE}${path}`, { ...options, headers: buildHeaders(token) });
    }
  }
  return res;
}
