"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { usePreferencesStore } from "@/stores/preferences.store";
import { Button } from "./ui";

const emptySubscribe = () => () => {};

export function ThemeToggle() {
  const { preferences, setPreferences } = usePreferencesStore();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  if (!mounted) {
    return <div className="h-9 w-9" aria-hidden="true" />;
  }

  const isDark =
    preferences.theme === "dark" ||
    (preferences.theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => setPreferences({ theme: isDark ? "light" : "dark" })}
    >
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </Button>
  );
}
