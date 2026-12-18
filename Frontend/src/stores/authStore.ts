import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Account, AuthTokenResponse } from "@/types/api";

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  account: Account | null;
  setSession: (resp: AuthTokenResponse) => void;
  setAccount: (account: Account) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      account: null,
      setSession: (resp) =>
        set({
          accessToken: resp.access_token,
          refreshToken: resp.refresh_token,
          account: resp.account,
        }),
      setAccount: (account) => set({ account }),
      clearSession: () => set({ accessToken: null, refreshToken: null, account: null }),
    }),
    { name: "pmc-auth" }
  )
);
