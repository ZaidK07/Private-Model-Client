import { create } from "zustand";
import { persist } from "zustand/middleware";

type ThemeMode = "light" | "dark";
export type ChatWidthMode = "default" | "wide" | "fill";

export const CHAT_WIDTH_CLASSES: Record<ChatWidthMode, string> = {
  default: "max-w-3xl",
  wide: "max-w-5xl",
  fill: "max-w-none",
};

interface UiState {
  theme: ThemeMode;
  sidebarOpen: boolean;
  chatWidth: ChatWidthMode;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  setSidebarOpen: (open: boolean) => void;
  setChatWidth: (mode: ChatWidthMode) => void;
}

function applyThemeClass(theme: ThemeMode) {
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
  }
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      theme: "light",
      sidebarOpen: true,
      chatWidth: "default",
      toggleTheme: () => {
        const next: ThemeMode = get().theme === "light" ? "dark" : "light";
        applyThemeClass(next);
        set({ theme: next });
      },
      setTheme: (theme) => {
        applyThemeClass(theme);
        set({ theme });
      },
      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
      setChatWidth: (chatWidth) => set({ chatWidth }),
    }),
    {
      name: "pmc-ui",
      onRehydrateStorage: () => (state) => {
        if (state?.theme) applyThemeClass(state.theme);
      },
    }
  )
);
