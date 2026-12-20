"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Film,
  Grid2x2,
  Headphones,
  List,
  Loader2,
  PlayCircle,
  Search,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, ConfirmDialog, Input, Skeleton } from "@/components/ui";
import { cn, extractApiError, formatBytes, formatDuration, formatRelativeDate, STATUS_META } from "@/lib/utils";
import { deleteVideoById, fetchVideos } from "@/services/videos";
import type { VideoItem, VideoStatus } from "@/types/api";

export default function VideosLibraryPage() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<"grid" | "list">("grid");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<VideoStatus | "all">("all");
  const [sortBy, setSortBy] = useState<"createdAt" | "title" | "duration">("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [videoToDelete, setVideoToDelete] = useState<VideoItem | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["videos", { search, status, sortBy, sortOrder }],
    queryFn: () =>
      fetchVideos({
        search: search || undefined,
        status,
        sortBy,
        sortOrder,
      }),
    refetchInterval: (q) =>
      q.state.data?.videos.some((v) => STATUS_META[v.status]?.isProcessing) ? 4000 : false,
  });

  const deleteMutation = useMutation({
    mutationFn: (videoId: string) => deleteVideoById(videoId),
    onSuccess: async () => {
      toast.success("Video and all associated assets deleted");
      setVideoToDelete(null);
      await queryClient.invalidateQueries({ queryKey: ["videos"] });
    },
    onError: (err) => toast.error(extractApiError(err, "Failed to delete video")),
  });

  const videos = data?.videos ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Video Library</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage, search, and open your accessible educational videos.
          </p>
        </div>
        <Link href="/dashboard/upload">
          <Button variant="gradient">
            <UploadCloud className="h-4 w-4" aria-hidden="true" />
            Upload Video
          </Button>
        </Link>
      </div>

      {/* Toolbar */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1 md:max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by title, topic, or description..."
              aria-label="Search videos"
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as VideoStatus | "all")}
              aria-label="Filter by status"
              className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-medium text-foreground"
            >
              <option value="all">All statuses</option>
              <option value="completed">Completed</option>
              <option value="queued">Queued</option>
              <option value="processing">Processing</option>
              <option value="transcribing">Transcribing</option>
              <option value="analyzing">AI Analysis</option>
              <option value="synthesizing">Generating Audio</option>
              <option value="failed">Failed</option>
            </select>

            <select
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [field, order] = e.target.value.split(":") as [
                  "createdAt" | "title" | "duration",
                  "asc" | "desc",
                ];
                setSortBy(field);
                setSortOrder(order);
              }}
              aria-label="Sort videos"
              className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-medium text-foreground"
            >
              <option value="createdAt:desc">Newest first</option>
              <option value="createdAt:asc">Oldest first</option>
              <option value="title:asc">Title A–Z</option>
              <option value="duration:desc">Longest first</option>
            </select>

            <div className="inline-flex rounded-xl border border-border bg-muted/40 p-1" role="group" aria-label="View layout">
              <button
                type="button"
                aria-label="Grid view"
                aria-pressed={view === "grid"}
                onClick={() => setView("grid")}
                className={cn(
                  "rounded-lg p-1.5 transition-colors cursor-pointer",
                  view === "grid" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Grid2x2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="List view"
                aria-pressed={view === "list"}
                onClick={() => setView("list")}
                className={cn(
                  "rounded-lg p-1.5 transition-colors cursor-pointer",
                  view === "list" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </Card>

      {/* States */}
      {isLoading && (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}

      {isError && (
        <Card className="p-8 text-center">
          <p className="text-sm text-destructive">Unable to load your videos.</p>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => refetch()}>
            Retry
          </Button>
        </Card>
      )}

      {!isLoading && !isError && videos.length === 0 && (
        <Card className="flex flex-col items-center justify-center p-14 text-center">
          <Film className="mb-3 h-12 w-12 text-muted-foreground/40" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold">No videos found</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            {search || status !== "all"
              ? "Try adjusting your search query or status filter."
              : "Upload your first educational video to start building your accessible library."}
          </p>
          <Link href="/dashboard/upload" className="mt-5">
            <Button variant="gradient">Upload Video</Button>
          </Link>
        </Card>
      )}

      {/* Grid View */}
      {!isLoading && videos.length > 0 && view === "grid" && (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {videos.map((video) => {
            const meta = STATUS_META[video.status] ?? STATUS_META.uploaded;
            return (
              <Card key={video.videoId} className="group flex flex-col overflow-hidden transition-all hover:border-primary/40 hover:shadow-md">
                <Link
                  href={`/dashboard/videos/${video.videoId}`}
                  className="relative flex aspect-video items-center justify-center overflow-hidden bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-950"
                >
                  {video.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={video.thumbnailUrl}
                      alt={video.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <PlayCircle className="h-12 w-12 text-indigo-300/80 transition-transform group-hover:scale-110" aria-hidden="true" />
                  )}
                  <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/75 px-2 py-0.5 font-mono text-xs text-white">
                    {formatDuration(video.duration)}
                  </span>
                </Link>

                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      href={`/dashboard/videos/${video.videoId}`}
                      className="line-clamp-1 font-semibold hover:text-primary"
                    >
                      {video.title}
                    </Link>
                    <Badge className={cn("shrink-0 border text-[10px]", meta.className)}>
                      {meta.isProcessing && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                      {meta.label}
                    </Badge>
                  </div>

                  <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">
                    {video.description || video.topic || "Educational video resource"}
                  </p>

                  <div className="mt-auto flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground mt-4">
                    <span className="inline-flex items-center gap-1">
                      <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                      {video.descriptionCount} descriptions
                    </span>
                    <div className="flex items-center gap-1">
                      <span>{formatRelativeDate(video.createdAt)}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        aria-label={`Delete ${video.title}`}
                        onClick={() => setVideoToDelete(video)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* List View */}
      {!isLoading && videos.length > 0 && view === "list" && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/50 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Video</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Duration</th>
                  <th className="px-4 py-3 font-medium">Size</th>
                  <th className="px-4 py-3 font-medium">Descriptions</th>
                  <th className="px-4 py-3 font-medium">Uploaded</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {videos.map((video) => {
                  const meta = STATUS_META[video.status] ?? STATUS_META.uploaded;
                  return (
                    <tr key={video.videoId} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium">
                        <Link href={`/dashboard/videos/${video.videoId}`} className="hover:text-primary">
                          {video.title}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <Badge className={cn("border", meta.className)}>{meta.label}</Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{formatDuration(video.duration)}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">{formatBytes(video.fileSize)}</td>
                      <td className="px-4 py-3 text-xs">{video.descriptionCount}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {formatRelativeDate(video.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link href={`/dashboard/videos/${video.videoId}`}>
                            <Button variant="outline" size="sm">Open</Button>
                          </Link>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                            aria-label={`Delete ${video.title}`}
                            onClick={() => setVideoToDelete(video)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(videoToDelete)}
        title="Delete video permanently?"
        description={`This will permanently remove "${videoToDelete?.title ?? ""}" along with its private S3 video, transcript, frames, audio descriptions, and job history.`}
        confirmLabel="Delete Video"
        destructive
        loading={deleteMutation.isPending}
        onCancel={() => setVideoToDelete(null)}
        onConfirm={() => videoToDelete && deleteMutation.mutate(videoToDelete.videoId)}
      />
    </div>
  );
}
