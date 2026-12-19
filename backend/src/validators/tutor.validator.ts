import { z } from "zod";

export const tutorAskSchema = z.object({
  videoId: z.string().trim().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  conversationId: z
    .string()
    .trim()
    .min(4)
    .max(128)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
  question: z.string().trim().min(1).max(2000),
  currentTimestamp: z.number().min(0).default(0),
});

export const conversationIdParamSchema = z.object({
  conversationId: z.string().trim().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
});

export const listConversationsQuerySchema = z.object({
  videoId: z.string().trim().min(4).max(128).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  cursor: z.string().max(1024).optional(),
});
