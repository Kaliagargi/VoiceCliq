"use client";

import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { Toaster } from "sonner";
import { usePreferencesStore } from "@/stores/preferences.store";

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 20_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  const preferences = usePreferencesStore((s) => s.preferences);

  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = () => {
      const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const shouldBeDark =
        preferences.theme === "dark" || (preferences.theme === "system" && systemDark);
      root.classList.toggle("dark", shouldBeDark);
    };

    applyTheme();
    root.classList.toggle("high-contrast", preferences.highContrast);
    root.classList.toggle("reduce-motion", preferences.reducedMotion);
    root.classList.toggle("font-large", preferences.fontSize === "large");
    root.classList.toggle("font-xlarge", preferences.fontSize === "xlarge");

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [
    preferences.theme,
    preferences.highContrast,
    preferences.reducedMotion,
    preferences.fontSize,
  ]);

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion={preferences.reducedMotion ? "always" : "user"}>
        <a href="#main-content" className="sr-skip-link">
          Skip to main content
        </a>
        {children}
        <Toaster
          position="bottom-right"
          richColors
          closeButton
          toastOptions={{
            className: "rounded-xl border border-border bg-card text-foreground shadow-lg",
          }}
        />
      </MotionConfig>
    </QueryClientProvider>
  );
}
