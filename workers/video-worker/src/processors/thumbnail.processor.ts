import path from "node:path";
import { getWorkerConfig } from "../config/env";
import { runCommand } from "../utils/command";

export async function generateThumbnail(
  inputVideoPath: string,
  outputDir: string,
  duration: number
): Promise<string> {
  const { ffmpegPath } = getWorkerConfig();
  const thumbnailPath = path.join(outputDir, "thumbnail.jpg");
  const seekSeconds = Math.min(Math.max(1, duration * 0.12), Math.max(0, duration - 1));

  const result = await runCommand(
    ffmpegPath,
    [
      "-y",
      "-ss",
      seekSeconds.toFixed(2),
      "-i",
      inputVideoPath,
      "-frames:v",
      "1",
      "-vf",
      "scale='min(640,iw)':-2",
      "-q:v",
      "3",
      thumbnailPath,
    ],
    60_000
  );

  if (result.exitCode !== 0) {
    throw new Error(`Thumbnail generation failed (code ${result.exitCode}): ${result.stderr.slice(0, 500)}`);
  }

  return thumbnailPath;
}
