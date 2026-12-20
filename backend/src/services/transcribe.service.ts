import {
  GetTranscriptionJobCommand,
  StartTranscriptionJobCommand,
  type LanguageCode,
} from "@aws-sdk/client-transcribe";
import { getTranscribeClient } from "../config/aws";
import { getConfig } from "../config/env";
import { memoryStore } from "../repositories/memory.store";
import type { TranscriptDocument, TranscriptSegment } from "../types/domain";
import { BadRequestError, UpstreamServiceError } from "../utils/errors";
import { logger } from "../utils/logger";
import { buildProcessedPrefix } from "../utils/sanitize";
import { getJsonObject, putJsonObject } from "./s3.service";

const SUPPORTED_LANGUAGES = new Set([
  "en-US",
  "en-GB",
  "en-IN",
  "hi-IN",
  "es-US",
  "fr-FR",
  "de-DE",
  "pt-BR",
  "ja-JP",
]);

function resolveLanguageCode(language: string): LanguageCode {
  if (SUPPORTED_LANGUAGES.has(language)) return language as LanguageCode;
  if (language.toLowerCase().startsWith("hi")) return "hi-IN";
  if (language.toLowerCase().startsWith("en")) return "en-US";
  if (language.toLowerCase().startsWith("es")) return "es-US";
  if (language.toLowerCase().startsWith("fr")) return "fr-FR";
  if (language.toLowerCase().startsWith("de")) return "de-DE";
  throw new BadRequestError(`Unsupported transcription language: ${language}`, undefined, "UNSUPPORTED_LANGUAGE");
}

interface RawTranscribeItem {
  type: string;
  start_time?: string;
  end_time?: string;
  speaker_label?: string;
  alternatives?: Array<{ content: string; confidence?: string }>;
}

interface RawTranscribeOutput {
  results?: {
    transcripts?: Array<{ transcript: string }>;
    items?: RawTranscribeItem[];
    audio_segments?: Array<{
      id?: number;
      start_time?: string;
      end_time?: string;
      transcript?: string;
      speaker_label?: string;
    }>;
  };
}

export function normalizeTranscribeOutput(params: {
  videoId: string;
  language: string;
  raw: RawTranscribeOutput;
}): TranscriptDocument {
  const fullText = params.raw.results?.transcripts?.[0]?.transcript?.trim() ?? "";
  const audioSegments = params.raw.results?.audio_segments ?? [];
  const items = params.raw.results?.items ?? [];

  let segments: TranscriptSegment[] = [];

  if (audioSegments.length > 0) {
    segments = audioSegments
      .filter((s) => s.transcript?.trim())
      .map((s, idx) => ({
        id: `seg_${String(s.id ?? idx).padStart(4, "0")}`,
        startTime: Number.parseFloat(s.start_time ?? "0"),
        endTime: Number.parseFloat(s.end_time ?? s.start_time ?? "0"),
        text: (s.transcript ?? "").trim(),
        ...(s.speaker_label ? { speaker: s.speaker_label } : {}),
      }));
  } else if (items.length > 0) {
    // Fallback: group word items into ~8-second segments
    let currentWords: string[] = [];
    let startTime = 0;
    let endTime = 0;
    let speaker: string | undefined;
    let confSum = 0;
    let confCount = 0;

    const flush = () => {
      if (currentWords.length === 0) return;
      segments.push({
        id: `seg_${String(segments.length).padStart(4, "0")}`,
        startTime,
        endTime,
        text: currentWords.join(" ").replace(/\s+([,.!?;:])/g, "$1"),
        ...(speaker ? { speaker } : {}),
        ...(confCount > 0 ? { confidence: Number((confSum / confCount).toFixed(3)) } : {}),
      });
      currentWords = [];
      confSum = 0;
      confCount = 0;
      speaker = undefined;
    };

    for (const item of items) {
      const alt = item.alternatives?.[0];
      if (!alt) continue;
      if (item.type === "punctuation") {
        if (currentWords.length > 0) {
          currentWords[currentWords.length - 1] += alt.content;
        }
        continue;
      }
      const wordStart = Number.parseFloat(item.start_time ?? String(endTime));
      const wordEnd = Number.parseFloat(item.end_time ?? String(wordStart));
      if (currentWords.length === 0) {
        startTime = wordStart;
        speaker = item.speaker_label;
      } else if (
        wordStart - startTime >= 8 ||
        (item.speaker_label && speaker && item.speaker_label !== speaker)
      ) {
        flush();
        startTime = wordStart;
        speaker = item.speaker_label;
      }
      endTime = wordEnd;
      currentWords.push(alt.content);
      const c = Number.parseFloat(alt.confidence ?? "");
      if (Number.isFinite(c)) {
        confSum += c;
        confCount += 1;
      }
    }
    flush();
  }

  return {
    schemaVersion: "1.0",
    videoId: params.videoId,
    language: params.language,
    provider: "amazon-transcribe",
    fullText,
    segments,
    generatedAt: new Date().toISOString(),
  };
}

export async function startTranscriptionJob(params: {
  videoId: string;
  jobId: string;
  userId: string;
  audioObjectKey: string;
  language: string;
}): Promise<{ transcribeJobName: string; rawOutputKey: string }> {
  const config = getConfig();
  const languageCode = resolveLanguageCode(params.language);
  // Unique per attempt: Transcribe job names cannot be reused, and a retried job needs a new one.
  const transcribeJobName =
    `drishtiai-${config.environment}-${params.videoId}-${params.jobId}-${Date.now().toString(36)}`.slice(0, 200);
  const rawOutputKey = `${config.transcribeOutputPrefix}/${config.environment}/${params.userId}/${params.videoId}/${transcribeJobName}.json`;

  if (config.useMockAws) {
    logger.info("Mock Transcribe job started", { transcribeJobName, videoId: params.videoId });
    return { transcribeJobName, rawOutputKey };
  }

  const ext = params.audioObjectKey.split(".").pop()?.toLowerCase();
  const mediaFormat = ext === "flac" ? "flac" : ext === "mp3" ? "mp3" : ext === "mp4" ? "mp4" : "wav";

  await getTranscribeClient().send(
    new StartTranscriptionJobCommand({
      TranscriptionJobName: transcribeJobName,
      LanguageCode: languageCode,
      MediaFormat: mediaFormat,
      Media: {
        MediaFileUri: `s3://${config.awsS3Bucket}/${params.audioObjectKey}`,
      },
      OutputBucketName: config.awsS3Bucket,
      OutputKey: rawOutputKey,
      Settings: {
        ShowSpeakerLabels: true,
        MaxSpeakerLabels: 4,
      },
    })
  );

  return { transcribeJobName, rawOutputKey };
}

export async function fetchAndNormalizeTranscript(params: {
  videoId: string;
  userId: string;
  transcribeJobName: string;
  rawOutputKey: string;
  language: string;
}): Promise<{ status: "IN_PROGRESS" | "COMPLETED" | "FAILED"; transcriptObjectKey?: string; errorMessage?: string }> {
  const config = getConfig();
  const normalizedKey = `${buildProcessedPrefix(config.environment, params.userId, params.videoId)}/transcript.json`;

  if (config.useMockAws) {
    const doc: TranscriptDocument = {
      schemaVersion: "1.0",
      videoId: params.videoId,
      language: params.language,
      provider: "mock",
      fullText:
        "Welcome to this lesson. Notice the diagram shown on screen highlighting each concept and how they relate over time.",
      segments: [
        {
          id: "seg_0000",
          startTime: 0,
          endTime: 10.5,
          text: "Welcome to this lesson. Notice the introductory slide outlining our objectives.",
          speaker: "spk_0",
          confidence: 0.98,
        },
        {
          id: "seg_0001",
          startTime: 10.5,
          endTime: 24.0,
          text: "Today we will examine how motion is represented.",
          speaker: "spk_0",
          confidence: 0.96,
        },
        {
          id: "seg_0002",
          startTime: 40.0,
          endTime: 56.0,
          text: "As you can clearly see on this chart, the motion is constant.",
          speaker: "spk_0",
          confidence: 0.97,
        },
      ],
      generatedAt: new Date().toISOString(),
    };
    memoryStore.transcripts.set(normalizedKey, doc);
    await putJsonObject(normalizedKey, doc);
    return { status: "COMPLETED", transcriptObjectKey: normalizedKey };
  }

  const res = await getTranscribeClient().send(
    new GetTranscriptionJobCommand({ TranscriptionJobName: params.transcribeJobName })
  );
  const job = res.TranscriptionJob;
  if (!job) {
    throw new UpstreamServiceError("Transcription job not found", "TRANSCRIBE_NOT_FOUND");
  }

  if (job.TranscriptionJobStatus === "FAILED") {
    return { status: "FAILED", errorMessage: job.FailureReason ?? "Transcription failed" };
  }

  if (job.TranscriptionJobStatus !== "COMPLETED") {
    return { status: "IN_PROGRESS" };
  }

  const raw = await getJsonObject<RawTranscribeOutput>(params.rawOutputKey);
  const normalized = normalizeTranscribeOutput({
    videoId: params.videoId,
    language: params.language,
    raw,
  });

  await putJsonObject(normalizedKey, normalized);
  return { status: "COMPLETED", transcriptObjectKey: normalizedKey };
}

export async function getStoredTranscript(transcriptObjectKey: string): Promise<TranscriptDocument | null> {
  const config = getConfig();
  if (config.useMockAws) {
    const cached = memoryStore.transcripts.get(transcriptObjectKey);
    if (cached) return cached;
  }
  try {
    return await getJsonObject<TranscriptDocument>(transcriptObjectKey);
  } catch {
    return null;
  }
}

function rawTranscriptKey(userId: string, videoId: string, transcribeJobName: string): string {
  const config = getConfig();
  return `${config.transcribeOutputPrefix}/${config.environment}/${userId}/${videoId}/${transcribeJobName}.json`;
}

/**
 * Starts (once) or polls the transcription for a processing job. Called by the video worker
 * through the internal API so Transcribe access and transcript normalisation live in one place.
 * Videos without an audio track get an explicit empty transcript instead of a failed job.
 */
export async function advanceJobTranscription(params: {
  job: { jobId: string; videoId: string; userId: string; transcribeJobName?: string };
  language: string;
  audioObjectKey?: string;
}): Promise<{
  status: "IN_PROGRESS" | "COMPLETED" | "FAILED";
  transcribeJobName?: string;
  transcriptObjectKey?: string;
  errorMessage?: string;
}> {
  const config = getConfig();
  const { job } = params;

  if (!params.audioObjectKey && !job.transcribeJobName) {
    const key = `${buildProcessedPrefix(config.environment, job.userId, job.videoId)}/transcript.json`;
    const empty: TranscriptDocument = {
      schemaVersion: "1.0",
      videoId: job.videoId,
      language: params.language,
      provider: "none",
      fullText: "",
      segments: [],
      generatedAt: new Date().toISOString(),
    };
    if (config.useMockAws) memoryStore.transcripts.set(key, empty);
    await putJsonObject(key, empty);
    return { status: "COMPLETED", transcriptObjectKey: key };
  }

  let transcribeJobName = job.transcribeJobName;
  if (!transcribeJobName) {
    const started = await startTranscriptionJob({
      videoId: job.videoId,
      jobId: job.jobId,
      userId: job.userId,
      audioObjectKey: params.audioObjectKey as string,
      language: params.language,
    });
    transcribeJobName = started.transcribeJobName;
    return { status: "IN_PROGRESS", transcribeJobName };
  }

  const result = await fetchAndNormalizeTranscript({
    videoId: job.videoId,
    userId: job.userId,
    transcribeJobName,
    rawOutputKey: rawTranscriptKey(job.userId, job.videoId, transcribeJobName),
    language: params.language,
  });
  return { ...result, transcribeJobName };
}
