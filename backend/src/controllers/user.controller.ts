import type { Request, Response } from "express";
import { SUPPORTED_POLLY_VOICES } from "../services/polly.service";
import {
  getCurrentUserPreferences,
  getOrCreateCurrentUser,
  patchCurrentUser,
  patchCurrentUserPreferences,
} from "../services/user.service";
import { UnauthorizedError } from "../utils/errors";
import { sendSuccess } from "../utils/response";

function requireUser(req: Request) {
  if (!req.user) throw new UnauthorizedError();
  return req.user;
}

export async function getMe(req: Request, res: Response): Promise<void> {
  const actor = requireUser(req);
  const user = { ...(await getOrCreateCurrentUser(actor)), role: actor.role };
  sendSuccess(res, { user }, "User profile retrieved");
}

export async function updateMe(req: Request, res: Response): Promise<void> {
  const user = await patchCurrentUser(requireUser(req), req.body);
  sendSuccess(res, { user }, "Profile updated successfully");
}

export async function getPreferences(req: Request, res: Response): Promise<void> {
  const preferences = await getCurrentUserPreferences(requireUser(req));
  sendSuccess(res, { preferences, availableVoices: SUPPORTED_POLLY_VOICES }, "Preferences retrieved");
}

export async function updatePreferences(req: Request, res: Response): Promise<void> {
  const preferences = await patchCurrentUserPreferences(requireUser(req), req.body);
  sendSuccess(res, { preferences }, "Preferences updated successfully");
}
