import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { getWorkerConfig } from "../config/env";
import type { ExtractedFrame } from "../types/manifest";
import { runCommand } from "../utils/command";

/**
 * Parses FFmpeg showinfo stderr output to extract accurate presentation timestamps (pts_time).
 */
export function parseShowinfoTimestamps(stderr: string): number[] {
  const timestamps: number[] = [];
  const regex = /pts_time:([0-9]+(?:\.[0-9]+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(stderr)) !== null) {
    const t = Number.parseFloat(match[1]);
    if (Number.isFinite(t)) {
      timestamps.push(Number(t.toFixed(2)));
    }
  }
  return timestamps;
}

/**
 * Deduplicates consecutive frames using SHA-256 content hashes and enforces a maximum cap
 * evenly distributed across the video timeline.
 */
export function deduplicateAndCapFrames(
  frames: ExtractedFrame[],
  maxFrames: number
): { frames: ExtractedFrame[]; deduplicatedCount: number } {
  const seen = new Set<string>();
  const unique: ExtractedFrame[] = [];
  for (const frame of frames) {
    if (frame.hash && seen.has(frame.hash)) continue;
    if (frame.hash) seen.add(frame.hash);
    unique.push(frame);
  }

  const deduplicatedCount = frames.length - unique.length;
  if (unique.length <= maxFrames) {
    return {
      frames: unique.map((f, idx) => ({ ...f, frameIndex: idx })),
      deduplicatedCount,
    };
  }

  // Uniform sampling preserving first and last frame
  const sampled: ExtractedFrame[] = [];
  for (let i = 0; i < maxFrames; i++) {
    const index = Math.round((i * (unique.length - 1)) / (maxFrames - 1));
    sampled.push({ ...unique[index], frameIndex: i });
  }
  return { frames: sampled, deduplicatedCount };
}

export async function extractRepresentativeFrames(params: {
  inputVideoPath: string;
  outputDir: string;
  duration: number;
}): Promise<{ frames: ExtractedFrame[]; extractedCount: number; deduplicatedCount: number }> {
  const config = getWorkerConfig();
  const pattern = path.join(params.outputDir, "frame_%04d.jpg");

  // Combine scene-change detection with periodic interval fallback
  const filter = `select='gt(scene,${config.sceneThreshold})+isnan(prev_selected_t)+gte(t-prev_selected_t,${config.fallbackIntervalSeconds})',scale='min(${config.frameWidth},iw)':-2,showinfo`;

  const result = await runCommand(
    config.ffmpegPath,
    [
      "-hide_banner",
      "-y",
      "-i",
      params.inputVideoPath,
      "-vf",
      filter,
      "-fps_mode",
      "vfr",
      "-q:v",
      "4",
      "-frames:v",
      String(config.maxFrames * 2),
      pattern,
    ],
    15 * 60_000
  );

  if (result.exitCode !== 0) {
    throw new Error(`Frame extraction failed (code ${result.exitCode}): ${result.stderr.trim().slice(-1000)}`);
  }

  const files = (await readdir(params.outputDir))
    .filter((f) => f.startsWith("frame_") && f.endsWith(".jpg"))
    .sort();
  const timestamps = parseShowinfoTimestamps(result.stderr);

  const rawFrames: ExtractedFrame[] = [];
  for (let i = 0; i < files.length; i++) {
    const localPath = path.join(params.outputDir, files[i]);
    const bytes = await readFile(localPath);
    const hash = createHash("sha256").update(bytes).digest("hex");
    const fallbackTs =
      files.length > 1 ? Number(((i * params.duration) / (files.length - 1)).toFixed(2)) : 0;

    rawFrames.push({
      frameIndex: i,
      timestamp: timestamps[i] ?? fallbackTs,
      localPath,
      hash,
    });
  }

  const { frames, deduplicatedCount } = deduplicateAndCapFrames(rawFrames, config.maxFrames);
  return {
    frames,
    extractedCount: rawFrames.length,
    deduplicatedCount,
  };
}
