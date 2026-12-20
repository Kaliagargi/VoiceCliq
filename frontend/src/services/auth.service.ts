import api from "./api";
import type { User } from "@/types/api";

export interface AuthSessionResponse {
  accessToken: string;
  idToken: string;
  refreshToken: string;
  expiresIn: number;
  user: User;
}

export async function registerAccount(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<{ userId: string; email: string; requiresVerification: boolean }> {
  const res = await api.post("/auth/register", payload);
  return res.data.data;
}

export async function loginAccount(payload: {
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await api.post("/auth/login", payload);
  return res.data.data;
}

export async function logoutAccount(): Promise<void> {
  await api.post("/auth/logout").catch(() => undefined);
}

export async function verifyEmailCode(payload: { email: string; code: string }): Promise<void> {
  await api.post("/auth/verify-email", payload);
}

export async function resendCode(email: string): Promise<void> {
  await api.post("/auth/resend-code", { email });
}

export async function requestForgotPassword(email: string): Promise<{ devCode?: string }> {
  const res = await api.post("/auth/forgot-password", { email });
  return res.data.data ?? {};
}

export async function submitResetPassword(payload: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<void> {
  await api.post("/auth/reset-password", payload);
}
