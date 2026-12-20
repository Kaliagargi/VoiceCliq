"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Film,
  Headphones,
  Loader2,
  PlayCircle,
  Search,
  UploadCloud,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge, Button, Card, Input, Skeleton } from "@/components/ui";
import { cn, formatDuration, formatRelativeDate, STATUS_META } from "@/lib/utils";
import { fetchVideos } from "@/services/videos";
import { useAuthStore } from "@/stores/auth.store";
import type { VideoStatus } from "@/types/api";

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<VideoStatus | "all">("all");

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["videos", { search, status: statusFilter }],
    queryFn: () => fetchVideos({ search: search || undefined, status: statusFilter }),
    refetchInterval: (query) => {
      const hasProcessing = query.state.data?.videos.some(
        (v) => STATUS_META[v.status]?.isProcessing
      );
      return hasProcessing ? 4000 : false;
    },
  });

  const analytics = useMemo(
    () =>
      data?.analytics ?? {
        totalVideos: 0,
        completedVideos: 0,
        processingVideos: 0,
        failedVideos: 0,
        pendingUploadVideos: 0,
        totalDurationSeconds: 0,
        totalDescriptions: 0,
      },
    [data?.analytics]
  );

  const chartData = useMemo(
    () => [
      { name: "Completed", value: analytics.completedVideos, fill: "#10b981" },
      { name: "Processing", value: analytics.processingVideos, fill: "#6366f1" },
      { name: "Failed", value: analytics.failedVideos, fill: "#ef4444" },
      { name: "Pending", value: analytics.pendingUploadVideos, fill: "#94a3b8" },
    ],
    [analytics]
  );

  const statCards = [
    {
      label: "Total Videos",
      value: analytics.totalVideos,
      icon: Film,
      color: "text-indigo-600 dark:text-indigo-400 bg-indigo-500/10",
    },
    {
      label: "Completed",
      value: analytics.completedVideos,
      icon: CheckCircle2,
      color: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10",
    },
    {
      label: "Processing",
      value: analytics.processingVideos,
      icon: Loader2,
      color: "text-violet-600 dark:text-violet-400 bg-violet-500/10",
    },
    {
      label: "Total Duration",
      value: formatDuration(analytics.totalDurationSeconds),
      icon: Clock,
      color: "text-cyan-600 dark:text-cyan-400 bg-cyan-500/10",
    },
    {
      label: "Descriptions",
      value: analytics.totalDescriptions,
      icon: Headphones,
      color: "text-blue-600 dark:text-blue-400 bg-blue-500/10",
    },
    {
      label: "Failed",
      value: analytics.failedVideos,
      icon: AlertCircle,
      color: "text-red-600 dark:text-red-400 bg-red-500/10",
    },
  ];

  return (
    <div className="space-y-8">
      {/* Welcome Banner */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">
            Welcome back, {user?.name?.split(" ")[0] ?? "Learner"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Track your uploaded educational videos, processing jobs, and audio description libraries.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/demo">
            <Button variant="outline"><PlayCircle className="h-4 w-4" aria-hidden="true" /> Try demo</Button>
          </Link>
          <Link href="/dashboard/videos">
            <Button variant="outline">View Library</Button>
          </Link>
          <Link href="/dashboard/upload">
            <Button variant="gradient">
              <UploadCloud className="h-4 w-4" aria-hidden="true" />
              Upload Video
            </Button>
          </Link>
        </div>
      </div>

      {/* Real Analytics Grid */}
      <section aria-label="Learning statistics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.label} className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
                <span className={cn("inline-flex h-8 w-8 items-center justify-center rounded-lg", card.color)}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <div className="mt-3 font-display text-2xl font-bold">
                {isLoading ? <Skeleton className="h-7 w-12" /> : card.value}
              </div>
            </Card>
          );
        })}
      </section>

      {/* Chart + Recent Activity */}
      {isYoutubeLink(search) && (
        <Card className="border-primary/40 bg-primary/5 p-4" role="status">
          <p className="text-sm">
            This box searches videos you uploaded. YouTube links are analysed as lessons.{" "}
            <Link
              href={`/dashboard/lessons?url=${encodeURIComponent(search.trim())}`}
              className="font-semibold text-primary underline"
            >
              Open this YouTube video as a lesson
            </Link>
          </p>
        </Card>
      )}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-6 lg:col-span-5">
          <h2 className="font-display text-lg font-semibold">Processing Breakdown</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Live status distribution calculated from your uploaded records.
          </p>
          <div className="mt-6 h-56 w-full">
            {analytics.totalVideos === 0 && !isLoading ? (
              <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-border text-center text-sm text-muted-foreground">
                <Film className="mb-2 h-8 w-8 opacity-40" aria-hidden="true" />
                <p>No videos yet. Upload a lecture to see analytics.</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.18} />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: "0.75rem",
                      border: "1px solid var(--border)",
                      background: "var(--card)",
                      color: "var(--foreground)",
                    }}
                  />
                  <Bar dataKey="value" radius={[8, 8, 0, 0]}>
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card className="p-6 lg:col-span-7">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold">Recent Videos</h2>
              <p className="text-xs text-muted-foreground">Quickly jump back into your learning sessions.</p>
            </div>
            <div className="flex gap-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search your videos by title"
                  aria-label="Search your uploaded videos by title"
                  className="h-9 w-44 pl-9 sm:w-52"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as VideoStatus | "all")}
                aria-label="Filter videos by status"
                className="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
            </div>
          </div>

          <div className="mt-5 space-y-3">
            {isLoading && (
              <>
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </>
            )}

            {isError && (
              <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                Failed to load videos.{" "}
                <button type="button" onClick={() => refetch()} className="underline font-semibold">
                  Retry
                </button>
              </div>
            )}

            {!isLoading && !isError && (data?.videos.length ?? 0) === 0 && (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border px-6 py-12 text-center">
                <UploadCloud className="mb-3 h-10 w-10 text-muted-foreground/50" aria-hidden="true" />
                <p className="font-medium">No matching videos found</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Upload your first educational video to start generating accessible descriptions.
                </p>
                <Link href="/dashboard/upload" className="mt-4">
                  <Button variant="default" size="sm">
                    Upload Video
                  </Button>
                </Link>
              </div>
            )}

            {!isLoading &&
              data?.videos.slice(0, 6).map((video) => {
                const meta = STATUS_META[video.status] ?? STATUS_META.uploaded;
                return (
                  <Link
                    key={video.videoId}
                    href={`/dashboard/videos/${video.videoId}`}
                    className="group flex items-center justify-between gap-4 rounded-xl border border-border p-3.5 transition-colors hover:border-primary/40 hover:bg-muted/40"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <div className="flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br from-indigo-950 to-slate-900 text-indigo-300">
                        {video.thumbnailUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={video.thumbnailUrl}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <PlayCircle className="h-5 w-5 opacity-80 group-hover:scale-110 transition-transform" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-medium group-hover:text-primary">{video.title}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span>{formatDuration(video.duration)}</span>
                          <span>&bull;</span>
                          <span>{video.descriptionCount} descriptions</span>
                          <span>&bull;</span>
                          <span>{formatRelativeDate(video.createdAt)}</span>
                        </div>
                      </div>
                    </div>
                    <Badge className={cn("shrink-0 border", meta.className)}>
                      {meta.isProcessing && (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      )}
                      {meta.label}
                    </Badge>
                  </Link>
                );
              })}
          </div>
        </Card>
      </div>
    </div>
  );
}

function isYoutubeLink(text: string): boolean {
  return /(youtube\.com\/(watch|shorts)|youtu\.be\/)/i.test(text) || /^watch\?v=/i.test(text.trim());
}
