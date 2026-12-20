import { createUser, findUserById, updateUserProfile } from "../repositories/user.repository";
import { DEFAULT_USER_PREFERENCES, type AuthenticatedUser, type UserPreferences, type UserRecord } from "../types/domain";

export async function getOrCreateCurrentUser(actor: AuthenticatedUser): Promise<UserRecord> {
  const existing = await findUserById(actor.userId);
  if (existing) return existing;

  const now = new Date().toISOString();
  return createUser({
    userId: actor.userId,
    email: actor.email || `${actor.userId}@local.drishtiai`,
    name: actor.name || "Learner",
    role: actor.role,
    preferences: { ...DEFAULT_USER_PREFERENCES },
    createdAt: now,
    updatedAt: now,
  });
}

export async function patchCurrentUser(actor: AuthenticatedUser, input: { name: string }): Promise<UserRecord> {
  await getOrCreateCurrentUser(actor);
  const updated = await updateUserProfile(actor.userId, { name: input.name });
  return updated ?? getOrCreateCurrentUser(actor);
}

export async function getCurrentUserPreferences(actor: AuthenticatedUser): Promise<UserPreferences> {
  const user = await getOrCreateCurrentUser(actor);
  return { ...DEFAULT_USER_PREFERENCES, ...user.preferences };
}

export async function patchCurrentUserPreferences(
  actor: AuthenticatedUser,
  patch: Partial<UserPreferences>
): Promise<UserPreferences> {
  const user = await getOrCreateCurrentUser(actor);
  const merged: UserPreferences = {
    ...DEFAULT_USER_PREFERENCES,
    ...user.preferences,
    ...patch,
  };
  await updateUserProfile(actor.userId, { preferences: merged });
  return merged;
}
