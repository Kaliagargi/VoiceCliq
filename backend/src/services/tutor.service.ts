import { randomUUID } from "node:crypto";
import { assertOwnership } from "../middleware/authorize";
import {
  deleteConversation,
  findConversationByUserAndId,
  listConversationsByUser,
  saveConversation,
} from "../repositories/conversation.repository";
import { listDescriptionsByVideoId } from "../repositories/description.repository";
import type { AuthenticatedUser, TutorConversationRecord, TutorMessage } from "../types/domain";
import { NotFoundError } from "../utils/errors";
import { requestTutorAnswer } from "./ai-client.service";
import { getStoredTranscript } from "./transcribe.service";
import { getOwnedVideo } from "./video.service";

const CONTEXT_WINDOW_SECONDS = 45;

export async function askTutorProxy(
  actor: AuthenticatedUser,
  input: {
    videoId: string;
    conversationId?: string;
    question: string;
    currentTimestamp: number;
  }
) {
  const video = await getOwnedVideo(actor, input.videoId);

  let conversation: TutorConversationRecord | null = null;
  if (input.conversationId) {
    conversation = await findConversationByUserAndId(actor.userId, input.conversationId);
    if (conversation && conversation.userId !== actor.userId) {
      assertOwnership(conversation.userId, actor);
    }
  }

  const now = new Date().toISOString();
  if (!conversation) {
    conversation = {
      conversationId: input.conversationId ?? `conv_${randomUUID().replace(/-/g, "")}`,
      videoId: video.videoId,
      userId: actor.userId,
      title: input.question.slice(0, 72),
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
  }

  // Retrieve contextual slices (NO AI reasoning — pure data retrieval for teammate service)
  const [descriptions, transcript] = await Promise.all([
    listDescriptionsByVideoId(video.videoId, { includeRejected: false }),
    video.transcriptObjectKey ? getStoredTranscript(video.transcriptObjectKey) : Promise.resolve(null),
  ]);

  const minTime = Math.max(0, input.currentTimestamp - CONTEXT_WINDOW_SECONDS);
  const maxTime = input.currentTimestamp + CONTEXT_WINDOW_SECONDS;

  const nearbyTranscript = (transcript?.segments ?? [])
    .filter((s) => s.endTime >= minTime && s.startTime <= maxTime)
    .slice(0, 12)
    .map((s) => ({
      startTime: s.startTime,
      endTime: s.endTime,
      text: s.text,
      ...(s.speaker ? { speaker: s.speaker } : {}),
    }));

  const nearbyDescriptions = descriptions
    .filter((d) => d.timestamp >= minTime && d.timestamp <= maxTime)
    .slice(0, 8)
    .map((d) => ({
      id: d.descriptionId,
      timestamp: d.timestamp,
      description: d.description,
      visualType: d.visualType,
    }));

  const history = conversation.messages.slice(-10).map((m) => ({
    role: m.role,
    content: m.content,
    ...(m.timestamp !== undefined ? { timestamp: m.timestamp } : {}),
  }));

  const aiResponse = await requestTutorAnswer({
    schemaVersion: "1.0",
    conversationId: conversation.conversationId,
    videoId: video.videoId,
    question: input.question,
    currentTimestamp: input.currentTimestamp,
    language: video.language,
    context: {
      videoTitle: video.title,
      topic: video.topic,
      transcriptObjectKey: video.transcriptObjectKey,
      nearbyTranscript,
      nearbyDescriptions,
    },
    history,
  });

  const userMessage: TutorMessage = {
    messageId: `msg_${randomUUID().replace(/-/g, "")}`,
    role: "user",
    content: input.question,
    timestamp: input.currentTimestamp,
    createdAt: now,
  };

  const assistantMessage: TutorMessage = {
    messageId: `msg_${randomUUID().replace(/-/g, "")}`,
    role: "assistant",
    content: aiResponse.answer,
    timestamp: input.currentTimestamp,
    citations: aiResponse.citations,
    followUpQuestions: aiResponse.followUpQuestions,
    createdAt: new Date().toISOString(),
  };

  const updatedConversation: TutorConversationRecord = {
    ...conversation,
    messages: [...conversation.messages, userMessage, assistantMessage],
    updatedAt: assistantMessage.createdAt,
  };

  await saveConversation(updatedConversation);

  return {
    conversation: updatedConversation,
    reply: assistantMessage,
    modelMetadata: aiResponse.modelMetadata,
  };
}

export async function listUserConversations(
  actor: AuthenticatedUser,
  query: { videoId?: string; limit?: number; cursor?: string }
) {
  return listConversationsByUser(actor.userId, query);
}

export async function getOwnedConversation(actor: AuthenticatedUser, conversationId: string) {
  const conv = await findConversationByUserAndId(actor.userId, conversationId);
  if (!conv) throw new NotFoundError("Conversation not found", "CONVERSATION_NOT_FOUND");
  assertOwnership(conv.userId, actor);
  return conv;
}

export async function removeConversation(actor: AuthenticatedUser, conversationId: string) {
  await getOwnedConversation(actor, conversationId);
  await deleteConversation(actor.userId, conversationId);
}
