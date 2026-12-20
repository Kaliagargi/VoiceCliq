import api from "./api";
import type { PollyVoice, User, UserPreferences } from "@/types/api";

export async function fetchCurrentUser(): Promise<User> {
  const res = await api.get("/users/me");
  return res.data.data.user;
}

export async function updateCurrentUser(name: string): Promise<User> {
  const res = await api.patch("/users/me", { name });
  return res.data.data.user;
}

export async function fetchPreferences(): Promise<{
  preferences: UserPreferences;
  availableVoices: PollyVoice[];
}> {
  const res = await api.get("/users/me/preferences");
  return res.data.data;
}

export async function updatePreferences(
  patch: Partial<UserPreferences>
): Promise<UserPreferences> {
  const res = await api.patch("/users/me/preferences", patch);
  return res.data.data.preferences;
}
