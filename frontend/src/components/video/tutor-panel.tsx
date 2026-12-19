"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Clock,
  History,
  Loader2,
  MessageSquareText,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Textarea } from "@/components/ui";
import { extractApiError, formatDuration } from "@/lib/utils";
import { askTutor, deleteConversation, fetchConversations } from "@/services/tutor.service";
import type { TutorConversation } from "@/types/api";

const SUGGESTED_QUESTIONS = [
  "What visual information is shown at this moment?",
  "Can you summarize the concept discussed here?",
  "How does this connect to the previous slide?",
];

export function TutorPanel({
  videoId,
  currentTimestamp,
  onSeekTo,
}: {
  videoId: string;
  currentTimestamp: number;
  onSeekTo: (seconds: number) => void;
}) {
  const queryClient = useQueryClient();
  const [question, setQuestion] = useState("");
  const [activeConversation, setActiveConversation] = useState<TutorConversation | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const convQuery = useQuery({
    queryKey: ["tutor-conversations", videoId],
    queryFn: () => fetchConversations(videoId),
  });

  const askMutation = useMutation({
    mutationFn: (text: string) =>
      askTutor({
        videoId,
        conversationId: activeConversation?.conversationId,
        question: text,
        currentTimestamp,
      }),
    onSuccess: (res) => {
      setActiveConversation(res.conversation);
      setQuestion("");
      void queryClient.invalidateQueries({ queryKey: ["tutor-conversations", videoId] });
    },
    onError: (err) => toast.error(extractApiError(err, "Tutor service request failed")),
  });

  const deleteMutation = useMutation({
    mutationFn: (conversationId: string) => deleteConversation(conversationId),
    onSuccess: (_data, deletedId) => {
      if (activeConversation?.conversationId === deletedId) {
        setActiveConversation(null);
      }
      toast.success("Conversation cleared");
      void queryClient.invalidateQueries({ queryKey: ["tutor-conversations", videoId] });
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to delete conversation")),
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || askMutation.isPending) return;
    askMutation.mutate(trimmed);
  }

  const messages = activeConversation?.messages ?? [];
  const conversations = convQuery.data ?? [];

  return (
    <div className="flex h-full flex-col">
      {/* Header Controls */}
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <Badge variant="cyan" className="font-mono text-[10px]">
            <Clock className="h-3 w-3" aria-hidden="true" />
            At {formatDuration(currentTimestamp)}
          </Badge>
          <span className="text-[11px] text-muted-foreground">Proxy boundary</span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowHistory((v) => !v)}
            aria-expanded={showHistory}
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            History ({conversations.length})
          </Button>
          {activeConversation && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-destructive"
              aria-label="Clear current conversation"
              onClick={() => deleteMutation.mutate(activeConversation.conversationId)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* History Drawer */}
      {showHistory && (
        <div className="mt-3 max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-border bg-muted/40 p-2">
          <button
            type="button"
            onClick={() => {
              setActiveConversation(null);
              setShowHistory(false);
            }}
            className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-primary hover:bg-muted"
          >
            + Start new conversation
          </button>
          {conversations.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-muted-foreground">No saved conversations yet.</p>
          ) : (
            conversations.map((conv) => (
              <button
                key={conv.conversationId}
                type="button"
                onClick={() => {
                  setActiveConversation(conv);
                  setShowHistory(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-muted"
              >
                <span className="truncate font-medium">{conv.title}</span>
                <span className="ml-2 shrink-0 text-[10px] text-muted-foreground">
                  {conv.messages.length} msgs
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {/* Messages Area */}
      <div className="my-3 flex-1 space-y-3 overflow-y-auto pr-1" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border px-4 py-8 text-center">
            <MessageSquareText className="mb-2.5 h-8 w-8 text-primary/60" aria-hidden="true" />
            <p className="text-sm font-medium">Ask about this moment</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Questions are forwarded through the backend proxy to the external FastAPI AI tutor
              service with nearby transcript and description context.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => askMutation.mutate(q)}
                  disabled={askMutation.isPending}
                  className="rounded-full border border-border bg-muted/50 px-3 py-1 text-xs text-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.messageId}
              className={
                msg.role === "user"
                  ? "ml-8 rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2.5 text-sm text-primary-foreground"
                  : "mr-4 rounded-2xl rounded-tl-sm border border-border bg-muted/50 px-3.5 py-2.5 text-sm text-foreground"
              }
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-[10px] opacity-75">
                <span className="font-semibold uppercase">
                  {msg.role === "user" ? "You" : "Tutor Service"}
                </span>
                {msg.timestamp !== undefined && (
                  <button
                    type="button"
                    onClick={() => onSeekTo(msg.timestamp ?? 0)}
                    className="font-mono hover:underline cursor-pointer"
                  >
                    {formatDuration(msg.timestamp)}
                  </button>
                )}
              </div>
              <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>

              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {msg.citations.map((cit, idx) => (
                    <button
                      key={`${msg.messageId}-cit-${idx}`}
                      type="button"
                      onClick={() => onSeekTo(cit.timestamp)}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10 cursor-pointer"
                    >
                      <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                      {cit.type} @ {formatDuration(cit.timestamp)}
                    </button>
                  ))}
                </div>
              )}

              {msg.followUpQuestions && msg.followUpQuestions.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {msg.followUpQuestions.map((fq) => (
                    <button
                      key={fq}
                      type="button"
                      onClick={() => askMutation.mutate(fq)}
                      disabled={askMutation.isPending}
                      className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px] hover:border-primary/40 hover:text-primary cursor-pointer"
                    >
                      {fq}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))
        )}

        {askMutation.isPending && (
          <div className="mr-4 flex items-center gap-2 rounded-2xl border border-border bg-muted/40 px-3.5 py-3 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
            Forwarding request with video context...
          </div>
        )}
      </div>

      {/* Composer */}
      <form onSubmit={handleSubmit} className="space-y-2 border-t border-border pt-3">
        <Textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask a question about this lesson..."
          aria-label="Ask the tutor service a question"
          className="min-h-[68px] resize-none text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(e);
            }
          }}
        />
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-muted-foreground">Enter to send &bull; Shift+Enter for newline</span>
          <Button
            type="submit"
            size="sm"
            variant="gradient"
            disabled={!question.trim() || askMutation.isPending}
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            Send
          </Button>
        </div>
      </form>
    </div>
  );
}
