export interface ProcessingJobMessage {
  jobId: string;
  videoId: string;
  userId: string;
  originalObjectKey: string;
  language: string;
  topic?: string;
  idempotencyKey: string;
  attempt?: number;
}

export interface VideoProbeMetadata {
  duration: number;
  width: number;
  height: number;
  codec: string;
  fps: number;
  hasAudio: boolean;
  audioCodec?: string;
  sampleRate?: number;
  fileSizeBytes: number;
}

export interface ExtractedFrame {
  frameIndex: number;
  timestamp: number;
  localPath: string;
  objectKey?: string;
  sceneScore?: number;
  width?: number;
  height?: number;
  hash?: string;
}

export interface VideoAnalysisManifest {
  schemaVersion: "1.0";
  jobId: string;
  videoId: string;
  duration: number;
  language: string;
  topic?: string;
  transcriptObjectKey: string;
  frames: Array<{
    timestamp: number;
    objectKey: string;
    frameIndex: number;
    sceneScore?: number;
    width?: number;
    height?: number;
  }>;
  analysisConfig: {
    detectVisualGaps: boolean;
    generateDescriptions: boolean;
    confidenceThreshold: number;
    verbosity: "concise" | "standard" | "detailed";
  };
  metadata: {
    hasAudio: boolean;
    audioObjectKey?: string;
    thumbnailObjectKey?: string;
    videoCodec: string;
    resolution: string;
    fps: number;
    extractedFrameCount: number;
    deduplicatedFrameCount: number;
  };
}
