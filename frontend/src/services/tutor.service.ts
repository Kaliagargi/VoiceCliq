import api from "./api";
import type { TutorConversation, TutorMessage } from "@/types/api";

export async function askTutor(payload: {
  videoId: string;
  conversationId?: string;
  question: string;
  currentTimestamp: number;
}): Promise<{
  conversation: TutorConversation;
  reply: TutorMessage;
  modelMetadata?: Record<string, unknown>;
}> {
  const res = await api.post("/tutor/ask", payload);
  return res.data.data;
}

export async function fetchConversations(videoId?: string): Promise<TutorConversation[]> {
  const res = await api.get("/tutor/conversations", {
    params: videoId ? { videoId } : undefined,
  });
  return res.data.data.items ?? [];
}

export async function deleteConversation(conversationId: string): Promise<void> {
  await api.delete(`/tutor/conversations/${conversationId}`);
}
