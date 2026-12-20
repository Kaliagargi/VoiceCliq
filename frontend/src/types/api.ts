export type VideoStatus =
  | "pending_upload"
  | "uploaded"
  | "queued"
  | "processing"
  | "transcribing"
  | "analyzing"
  | "synthesizing"
  | "completed"
  | "failed";

export interface UserPreferences {
  theme: "light" | "dark" | "system";
  audioDescriptionsEnabled: boolean;
  autoPlayDescriptions: boolean;
  voiceId: string;
  speechRate: number;
  descriptionVolume: number;
  verbosity: "concise" | "standard" | "detailed";
  highContrast: boolean;
  reducedMotion: boolean;
  fontSize: "normal" | "large" | "xlarge";
  emailNotifications: boolean;
  processingAlerts: boolean;
}

export interface User {
  userId: string;
  email: string;
  name: string;
  role: "learner" | "educator" | "admin";
  preferences: UserPreferences;
  createdAt: string;
  updatedAt: string;
}

export interface ProcessingJob {
  jobId: string;
  videoId: string;
  status: VideoStatus;
  currentStage: string;
  progressPercent: number;
  retryCount: number;
  errorCode?: string;
  errorMessage?: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VideoItem {
  videoId: string;
  userId: string;
  title: string;
  description: string;
  topic?: string;
  language: string;
  originalObjectKey: string;
  thumbnailObjectKey?: string;
  thumbnailUrl?: string;
  playbackUrl?: string;
  duration: number;
  fileSize: number;
  contentType: string;
  status: VideoStatus;
  processingJobId?: string;
  descriptionCount: number;
  analysisProvider?: { name: string; model: string; review: "automatic" | "human" | "fixture" };
  width?: number;
  height?: number;
  latestJob?: ProcessingJob | null;
  createdAt: string;
  updatedAt: string;
}

export interface VideoAnalytics {
  totalVideos: number;
  completedVideos: number;
  processingVideos: number;
  failedVideos: number;
  pendingUploadVideos: number;
  totalDurationSeconds: number;
  totalDescriptions: number;
}

export interface AudioDescription {
  descriptionId: string;
  videoId: string;
  timestamp: number;
  endTimestamp: number;
  description: string;
  visualType: string;
  /** null when the AI provider reports no confidence (never invented). */
  confidence: number | null;
  importance: number;
  requiresDescription: boolean;
  reason: string;
  playbackPolicy?: "pause_video" | "verified_silence";
  reviewState?: "automatic" | "human" | "fixture";
  audioObjectKey?: string;
  audioUrl?: string;
  audioStatus: "pending" | "ready" | "skipped" | "failed";
}

export interface TranscriptSegment {
  id: string;
  startTime: number;
  endTime: number;
  text: string;
  speaker?: string;
  confidence?: number;
}

export interface TranscriptDocument {
  schemaVersion: "1.0";
  videoId: string;
  language: string;
  fullText: string;
  segments: TranscriptSegment[];
  generatedAt: string;
}

export interface TutorCitation {
  type: "transcript" | "description" | "frame";
  timestamp: number;
  excerpt: string;
  referenceId?: string;
}

export interface TutorMessage {
  messageId: string;
  role: "user" | "assistant";
  content: string;
  timestamp?: number;
  citations?: TutorCitation[];
  followUpQuestions?: string[];
  createdAt: string;
}

export interface TutorConversation {
  conversationId: string;
  videoId: string;
  title: string;
  messages: TutorMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface PollyVoice {
  id: string;
  label: string;
  language: string;
}
