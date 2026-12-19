import type { Request, Response } from "express";
import {
  askTutorProxy,
  getOwnedConversation,
  listUserConversations,
  removeConversation,
} from "../services/tutor.service";
import { UnauthorizedError } from "../utils/errors";
import { sendSuccess } from "../utils/response";

function requireUser(req: Request) {
  if (!req.user) throw new UnauthorizedError();
  return req.user;
}

export async function askTutor(req: Request, res: Response): Promise<void> {
  const result = await askTutorProxy(requireUser(req), req.body);
  sendSuccess(res, result, "Tutor response received");
}

export async function listConversations(req: Request, res: Response): Promise<void> {
  const query = (res.locals.validatedQuery ?? {}) as Parameters<typeof listUserConversations>[1];
  const result = await listUserConversations(requireUser(req), query);
  sendSuccess(res, result, "Conversations retrieved");
}

export async function getConversation(req: Request, res: Response): Promise<void> {
  const conversation = await getOwnedConversation(requireUser(req), String(req.params.conversationId));
  sendSuccess(res, { conversation }, "Conversation retrieved");
}

export async function deleteConversationHandler(req: Request, res: Response): Promise<void> {
  await removeConversation(requireUser(req), String(req.params.conversationId));
  sendSuccess(res, { deleted: true }, "Conversation deleted");
}
