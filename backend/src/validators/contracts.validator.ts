import { z } from "zod";

export const visualTypeSchema = z.enum([
  "diagram",
  "graph",
  "equation",
  "code",
  "table",
  "slide_text",
  "demonstration",
  "animation",
  "scene",
  "other",
]);

export const ANALYSIS_CONTRACT_VERSION = "1.1" as const;
export const TUTOR_CONTRACT_VERSION = "1.0" as const;

export const reviewStateSchema = z.enum(["automatic", "human", "fixture"]);

export const videoAnalysisInputSchema = z.object({
  schemaVersion: z.literal(ANALYSIS_CONTRACT_VERSION),
  jobId: z.string().min(1),
  videoId: z.string().min(1),
  duration: z.number().min(0),
  language: z.string().min(2).max(16),
  topic: z.string().max(200).optional(),
  transcriptObjectKey: z.string().min(1),
  source: z.object({
    objectKey: z.string().min(1).max(1024),
    contentType: z.enum(["video/mp4", "video/webm", "video/quicktime"]),
  }),
  frames: z.array(
    z.object({
      timestamp: z.number().min(0),
      objectKey: z.string().min(1),
      frameIndex: z.number().int().min(0),
      sceneScore: z.number().min(0).max(1).optional(),
      width: z.number().int().min(1).optional(),
      height: z.number().int().min(1).optional(),
    })
  ),
  analysisConfig: z.object({
    detectVisualGaps: z.boolean(),
    generateDescriptions: z.boolean(),
    confidenceThreshold: z.number().min(0).max(1),
    verbosity: z.enum(["concise", "standard", "detailed"]).optional(),
    maxDescriptions: z.number().int().min(1).max(500).optional(),
  }),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const videoAnalysisOutputSchema = z.object({
  schemaVersion: z.literal(ANALYSIS_CONTRACT_VERSION),
  jobId: z.string().min(1),
  videoId: z.string().min(1),
  status: z.enum(["completed", "partial", "failed"]),
  descriptions: z.array(
    z.object({
      id: z.string().min(1),
      timestamp: z.number().min(0),
      endTimestamp: z.number().min(0),
      visualType: visualTypeSchema,
      description: z.string().max(4000),
      confidence: z.number().min(0).max(1).nullable(),
      importance: z.number().min(0).max(1),
      requiresDescription: z.boolean(),
      reason: z.string().max(1000),
      evidence: z.object({
        frameObjectKey: z.string(),
        transcriptStart: z.number().min(0),
        transcriptEnd: z.number().min(0),
        transcriptExcerpt: z.string().optional(),
      }),
      playbackPolicy: z.enum(["pause_video", "verified_silence"]).optional(),
      reviewState: reviewStateSchema.optional(),
    })
  ),
  provider: z
    .object({ name: z.string(), model: z.string(), review: reviewStateSchema })
    .optional(),
  statistics: z.object({
    totalFrames: z.number().int().min(0),
    framesAnalyzed: z.number().int().min(0),
    gapsDetected: z.number().int().min(0),
    descriptionsGenerated: z.number().int().min(0),
    descriptionsRejected: z.number().int().min(0).optional(),
    processingTimeMs: z.number().min(0).optional(),
  }),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
    })
    .optional(),
});

export const tutorRequestContractSchema = z.object({
  schemaVersion: z.literal(TUTOR_CONTRACT_VERSION),
  conversationId: z.string().min(1),
  videoId: z.string().min(1),
  question: z.string().min(1).max(2000),
  currentTimestamp: z.number().min(0),
  language: z.string().min(2).max(16).optional(),
  context: z.object({
    videoTitle: z.string().optional(),
    topic: z.string().optional(),
    transcriptObjectKey: z.string().optional(),
    nearbyTranscript: z.array(
      z.object({
        startTime: z.number().min(0),
        endTime: z.number().min(0),
        text: z.string(),
        speaker: z.string().optional(),
      })
    ),
    nearbyDescriptions: z.array(
      z.object({
        id: z.string(),
        timestamp: z.number().min(0),
        description: z.string(),
        visualType: z.string(),
      })
    ),
  }),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
        timestamp: z.number().min(0).optional(),
      })
    )
    .max(20),
});

export const tutorResponseContractSchema = z.object({
  schemaVersion: z.literal(TUTOR_CONTRACT_VERSION),
  conversationId: z.string().min(1),
  answer: z.string().min(1).max(8000),
  citations: z.array(
    z.object({
      type: z.enum(["transcript", "description", "frame"]),
      timestamp: z.number().min(0),
      excerpt: z.string(),
      referenceId: z.string().optional(),
    })
  ),
  followUpQuestions: z.array(z.string().max(300)).max(6),
  confidence: z.number().min(0).max(1).optional(),
  modelMetadata: z.record(z.string(), z.unknown()).optional(),
});

export type VideoAnalysisInputContract = z.infer<typeof videoAnalysisInputSchema>;
export type VideoAnalysisOutputContract = z.infer<typeof videoAnalysisOutputSchema>;
export type TutorRequestContract = z.infer<typeof tutorRequestContractSchema>;
export type TutorResponseContract = z.infer<typeof tutorResponseContractSchema>;
