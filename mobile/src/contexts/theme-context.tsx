import { Capacitor } from "@capacitor/core";
import React, { createContext, useContext, useState, useEffect } from "react";

type Theme = "light" | "dark";

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = localStorage.getItem("vps-monitor-theme") as Theme;
    if (stored) return stored;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(theme);
    localStorage.setItem("vps-monitor-theme", theme);
    if (Capacitor.isNativePlatform()) {
      void import("@capacitor/status-bar").then(async ({ StatusBar, Style }) => {
        if (!root.classList.contains(theme)) return;
        // An inset WebView leaves the status bar on the OS window background.
        const top = getComputedStyle(root).getPropertyValue("--safe-area-inset-top");
        const nativeInset = Capacitor.getPlatform() === "android" && !(parseFloat(top) > 0);
        const style = nativeInset ? Style.Default : theme === "dark" ? Style.Dark : Style.Light;
        await StatusBar.setStyle({ style });
      }).catch(() => console.warn("Status bar style unavailable"));
    }
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
