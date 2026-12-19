import type { Request, Response } from "express";
import {
  confirmResetPassword,
  initiateForgotPassword,
  loginUser,
  logoutUser,
  refreshAuthTokens,
  registerUser,
  resendVerificationCode,
  verifyEmail,
} from "../services/cognito.service";
import { sendSuccess } from "../utils/response";

export async function register(req: Request, res: Response): Promise<void> {
  const result = await registerUser(req.body);
  sendSuccess(res, result, "Account registered successfully", 201);
}

export async function login(req: Request, res: Response): Promise<void> {
  const result = await loginUser(req.body);
  sendSuccess(res, result, "Login successful");
}

export async function refresh(req: Request, res: Response): Promise<void> {
  const result = await refreshAuthTokens(req.body);
  sendSuccess(res, result, "Token refreshed");
}

export async function logout(req: Request, res: Response): Promise<void> {
  const token = req.header("authorization")?.slice(7).trim() ?? "";
  await logoutUser(token);
  sendSuccess(res, { loggedOut: true }, "Logged out successfully");
}

export async function verify(req: Request, res: Response): Promise<void> {
  await verifyEmail(req.body);
  sendSuccess(res, { verified: true }, "Email verified successfully");
}

export async function resendCode(req: Request, res: Response): Promise<void> {
  await resendVerificationCode(req.body.email);
  sendSuccess(res, { sent: true }, "Verification code sent");
}

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  const result = await initiateForgotPassword(req.body.email);
  sendSuccess(res, result, "If an account exists, a password reset code has been sent");
}

export async function resetPassword(req: Request, res: Response): Promise<void> {
  await confirmResetPassword(req.body);
  sendSuccess(res, { reset: true }, "Password updated successfully");
}
