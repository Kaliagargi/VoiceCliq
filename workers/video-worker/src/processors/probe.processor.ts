import { stat } from "node:fs/promises";
import { getWorkerConfig } from "../config/env";
import type { VideoProbeMetadata } from "../types/manifest";
import { runCommand } from "../utils/command";

interface FFprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  sample_rate?: string;
}

interface FFprobeResult {
  format?: { duration?: string; size?: string };
  streams?: FFprobeStream[];
}

function parseFrameRate(rate?: string): number {
  if (!rate) return 0;
  const [num, den] = rate.split("/").map((v) => Number.parseFloat(v));
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return 0;
  return Number((num / den).toFixed(2));
}

export async function probeVideo(filePath: string): Promise<VideoProbeMetadata> {
  const { ffprobePath } = getWorkerConfig();
  const result = await runCommand(
    ffprobePath,
    [
      "-v",
      "error",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      filePath,
    ],
    60_000
  );

  if (result.exitCode !== 0) {
    throw new Error(`FFprobe failed (code ${result.exitCode}): ${result.stderr.slice(0, 500)}`);
  }

  const parsed = JSON.parse(result.stdout) as FFprobeResult;
  const videoStream = parsed.streams?.find((s) => s.codec_type === "video");
  if (!videoStream) {
    throw new Error("Input file does not contain a valid video stream");
  }
  const audioStream = parsed.streams?.find((s) => s.codec_type === "audio");
  const fileStat = await stat(filePath);
  const duration = Number.parseFloat(parsed.format?.duration ?? "0");

  return {
    duration: Number.isFinite(duration) ? Number(duration.toFixed(2)) : 0,
    width: videoStream.width ?? 0,
    height: videoStream.height ?? 0,
    codec: videoStream.codec_name ?? "unknown",
    fps: parseFrameRate(videoStream.r_frame_rate),
    hasAudio: Boolean(audioStream),
    audioCodec: audioStream?.codec_name,
    sampleRate: audioStream?.sample_rate ? Number.parseInt(audioStream.sample_rate, 10) : undefined,
    fileSizeBytes: fileStat.size,
  };
}
