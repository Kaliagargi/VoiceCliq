"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { User } from "@/types/api";

interface AuthState {
  user: User | null;
  accessToken: string | null;
  idToken: string | null;
  refreshToken: string | null;
  hydrated: boolean;
  setSession: (session: {
    user: User;
    accessToken: string;
    idToken: string;
    refreshToken: string;
  }) => void;
  updateTokens: (tokens: { accessToken: string; idToken: string; refreshToken?: string }) => void;
  setUser: (user: User) => void;
  clearSession: () => void;
  setHydrated: (hydrated: boolean) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      idToken: null,
      refreshToken: null,
      hydrated: false,
      setSession: (session) =>
        set({
          user: session.user,
          accessToken: session.accessToken,
          idToken: session.idToken,
          refreshToken: session.refreshToken,
        }),
      updateTokens: (tokens) =>
        set((state) => ({
          accessToken: tokens.accessToken,
          idToken: tokens.idToken,
          refreshToken: tokens.refreshToken ?? state.refreshToken,
        })),
      setUser: (user) => set({ user }),
      clearSession: () =>
        set({ user: null, accessToken: null, idToken: null, refreshToken: null }),
      setHydrated: (hydrated) => set({ hydrated }),
    }),
    {
      name: "drishtiai-auth-session",
      onRehydrateStorage: () => (state) => {
        state?.setHydrated(true);
      },
      partialize: (state) => ({
        user: state.user,
        accessToken: state.accessToken,
        idToken: state.idToken,
        refreshToken: state.refreshToken,
      }),
    }
  )
);
