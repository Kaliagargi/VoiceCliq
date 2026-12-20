import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { VideoStatus } from "@/types/api";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export const STATUS_META: Record<
  VideoStatus,
  { label: string; className: string; isProcessing: boolean }
> = {
  pending_upload: {
    label: "Awaiting Upload",
    className: "bg-slate-500/15 text-slate-800 dark:text-slate-300 border-slate-500/25",
    isProcessing: false,
  },
  uploaded: {
    label: "Uploaded",
    className: "bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/25",
    isProcessing: true,
  },
  queued: {
    label: "Queued",
    className: "bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 border-indigo-500/25",
    isProcessing: true,
  },
  processing: {
    label: "Extracting Media",
    className: "bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 border-indigo-500/25",
    isProcessing: true,
  },
  transcribing: {
    label: "Transcribing",
    className: "bg-violet-500/15 text-violet-800 dark:text-violet-300 border-violet-500/25",
    isProcessing: true,
  },
  analyzing: {
    label: "AI Analysis",
    className: "bg-purple-500/15 text-purple-800 dark:text-purple-300 border-purple-500/25",
    isProcessing: true,
  },
  synthesizing: {
    label: "Generating Audio",
    className: "bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border-cyan-500/25",
    isProcessing: true,
  },
  completed: {
    label: "Completed",
    className: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/25",
    isProcessing: false,
  },
  failed: {
    label: "Failed",
    className: "bg-red-500/15 text-red-800 dark:text-red-300 border-red-500/25",
    isProcessing: false,
  },
};

export function extractApiError(error: unknown, fallback = "Something went wrong"): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const resp = (error as { response?: { data?: { message?: string; error?: { message?: string } } } })
      .response;
    return resp?.data?.error?.message || resp?.data?.message || fallback;
  }
  if (error instanceof Error) return error.message;
  return fallback;
}
