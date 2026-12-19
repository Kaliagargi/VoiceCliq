import path from "node:path";
import { stat } from "node:fs/promises";
import { getWorkerConfig } from "../config/env";
import { runCommand } from "../utils/command";

/**
 * Extracts mono 16kHz PCM WAV audio suitable for Amazon Transcribe.
 * Returns null gracefully if the video has no audio track.
 */
export async function extractAudioForTranscribe(
  inputVideoPath: string,
  outputDir: string,
  hasAudio: boolean
): Promise<string | null> {
  if (!hasAudio) return null;

  const { ffmpegPath } = getWorkerConfig();
  const outputPath = path.join(outputDir, "audio.wav");

  const result = await runCommand(
    ffmpegPath,
    [
      "-y",
      "-i",
      inputVideoPath,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "pcm_s16le",
      outputPath,
    ],
    15 * 60_000
  );

  if (result.exitCode !== 0) {
    throw new Error(`Audio extraction failed (code ${result.exitCode}): ${result.stderr.slice(0, 500)}`);
  }

  const info = await stat(outputPath);
  if (info.size < 1024) {
    return null;
  }

  return outputPath;
}
