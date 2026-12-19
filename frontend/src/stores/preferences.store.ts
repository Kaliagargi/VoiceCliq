"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { UserPreferences } from "@/types/api";

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: "system",
  audioDescriptionsEnabled: true,
  autoPlayDescriptions: true,
  voiceId: "Joanna",
  speechRate: 1.0,
  descriptionVolume: 0.9,
  verbosity: "standard",
  highContrast: false,
  reducedMotion: false,
  fontSize: "normal",
  emailNotifications: true,
  processingAlerts: true,
};

interface PreferencesState {
  preferences: UserPreferences;
  setPreferences: (patch: Partial<UserPreferences>) => void;
  replacePreferences: (prefs: UserPreferences) => void;
}

export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      preferences: DEFAULT_PREFERENCES,
      setPreferences: (patch) =>
        set((state) => ({ preferences: { ...state.preferences, ...patch } })),
      replacePreferences: (prefs) => set({ preferences: { ...DEFAULT_PREFERENCES, ...prefs } }),
    }),
    { name: "drishtiai-preferences" }
  )
);
