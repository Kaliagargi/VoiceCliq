import type {
  ExtractedFrame,
  ProcessingJobMessage,
  VideoAnalysisManifest,
  VideoProbeMetadata,
} from "../types/manifest";

export function buildManifest(params: {
  job: ProcessingJobMessage;
  probe: VideoProbeMetadata;
  transcriptObjectKey: string;
  frames: ExtractedFrame[];
  audioObjectKey?: string;
  thumbnailObjectKey?: string;
  extractedCount: number;
  deduplicatedCount: number;
}): VideoAnalysisManifest {
  return {
    schemaVersion: "1.1",
    jobId: params.job.jobId,
    videoId: params.job.videoId,
    duration: params.probe.duration,
    language: params.job.language || "en-US",
    ...(params.job.topic ? { topic: params.job.topic } : {}),
    transcriptObjectKey: params.transcriptObjectKey,
    source: { objectKey: params.job.originalObjectKey, contentType: contentTypeFor(params.job.originalObjectKey) },
    frames: params.frames
      .filter((f): f is ExtractedFrame & { objectKey: string } => Boolean(f.objectKey))
      .map((f) => ({
        timestamp: f.timestamp,
        objectKey: f.objectKey,
        frameIndex: f.frameIndex,
        ...(f.sceneScore !== undefined ? { sceneScore: f.sceneScore } : {}),
        width: f.width ?? params.probe.width,
        height: f.height ?? params.probe.height,
      })),
    analysisConfig: {
      detectVisualGaps: true,
      generateDescriptions: true,
      confidenceThreshold: 0.75,
      verbosity: "standard",
    },
    metadata: {
      hasAudio: params.probe.hasAudio,
      ...(params.audioObjectKey ? { audioObjectKey: params.audioObjectKey } : {}),
      ...(params.thumbnailObjectKey ? { thumbnailObjectKey: params.thumbnailObjectKey } : {}),
      videoCodec: params.probe.codec,
      resolution: `${params.probe.width}x${params.probe.height}`,
      fps: params.probe.fps,
      extractedFrameCount: params.extractedCount,
      deduplicatedFrameCount: params.deduplicatedCount,
    },
  };
}

export function contentTypeFor(objectKey: string): "video/mp4" | "video/webm" | "video/quicktime" {
  const ext = objectKey.split(".").pop()?.toLowerCase();
  if (ext === "webm") return "video/webm";
  if (ext === "mov") return "video/quicktime";
  return "video/mp4";
}
