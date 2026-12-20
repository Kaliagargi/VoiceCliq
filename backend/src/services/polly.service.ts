import { SynthesizeSpeechCommand, type Engine, type VoiceId } from "@aws-sdk/client-polly";
import { getPollyClient } from "../config/aws";
import { getConfig } from "../config/env";
import type { AudioDescriptionRecord } from "../types/domain";
import { logger } from "../utils/logger";
import { chunkTextForPolly, withRetry } from "../utils/retry";
import { buildProcessedPrefix } from "../utils/sanitize";
import { putObjectBuffer } from "./s3.service";

export const SUPPORTED_POLLY_VOICES = [
  { id: "Joanna", label: "Joanna (US English, Female)", language: "en-US" },
  { id: "Matthew", label: "Matthew (US English, Male)", language: "en-US" },
  { id: "Ruth", label: "Ruth (US English, Female, Conversational)", language: "en-US" },
  { id: "Amy", label: "Amy (UK English, Female)", language: "en-GB" },
  { id: "Brian", label: "Brian (UK English, Male)", language: "en-GB" },
  { id: "Aditi", label: "Aditi (Indian English / Hindi, Female)", language: "en-IN" },
  { id: "Kajal", label: "Kajal (Indian English / Hindi, Female)", language: "en-IN" },
] as const;

function escapeSsml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toSsmlRate(speechRate: number): string {
  const clamped = Math.min(2.0, Math.max(0.5, speechRate));
  return `${Math.round(clamped * 100)}%`;
}

/**
 * Synthesizes speech audio from ALREADY-GENERATED textual description text using Amazon Polly.
 * This service performs TTS only and never generates or alters AI descriptions.
 */
export async function synthesizeDescriptionAudio(params: {
  userId: string;
  videoId: string;
  descriptionId: string;
  text: string;
  requiresDescription: boolean;
  voiceId?: string;
  speechRate?: number;
}): Promise<{ audioObjectKey?: string; status: "ready" | "skipped" | "failed" }> {
  // Never synthesize audio for rejected descriptions
  if (!params.requiresDescription || !params.text.trim()) {
    return { status: "skipped" };
  }

  const config = getConfig();
  const voiceId = (params.voiceId ?? config.pollyDefaultVoice) as VoiceId;
  const engine: Engine = config.pollyDefaultEngine;
  const speechRate = params.speechRate ?? 1.0;
  const objectKey = `${buildProcessedPrefix(config.environment, params.userId, params.videoId)}/audio/${params.descriptionId}.mp3`;

  if (config.useMockAws) {
    // No Polly in mock mode. Storing placeholder bytes as "ready" audio would be fake output, so the
    // description is marked failed and the player reads it with the browser's speech synthesis.
    logger.info("Mock AWS: Polly skipped, browser speech fallback will be used", {
      descriptionId: params.descriptionId,
    });
    return { status: "failed" };
  }

  try {
    const chunks = chunkTextForPolly(params.text, 2600);
    const buffers: Buffer[] = [];

    for (const chunk of chunks) {
      const ssml = `<speak><prosody rate="${toSsmlRate(speechRate)}">${escapeSsml(chunk)}</prosody></speak>`;
      const response = await withRetry(
        () =>
          getPollyClient().send(
            new SynthesizeSpeechCommand({
              Engine: engine,
              OutputFormat: "mp3",
              TextType: "ssml",
              Text: ssml,
              VoiceId: voiceId,
            })
          ),
        { attempts: 3, baseDelayMs: 300 }
      );
      if (!response.AudioStream) {
        throw new Error("Empty audio stream returned by Polly");
      }
      const bytes = await response.AudioStream.transformToByteArray();
      buffers.push(Buffer.from(bytes));
    }

    const combined = Buffer.concat(buffers);
    await putObjectBuffer(objectKey, combined, "audio/mpeg");

    return { audioObjectKey: objectKey, status: "ready" };
  } catch (error) {
    logger.error("Amazon Polly synthesis failed", {
      videoId: params.videoId,
      descriptionId: params.descriptionId,
      error: error instanceof Error ? error.message : "unknown",
    });
    return { status: "failed" };
  }
}

export async function synthesizeBatchDescriptions(params: {
  userId: string;
  videoId: string;
  descriptions: AudioDescriptionRecord[];
  voiceId?: string;
  speechRate?: number;
}): Promise<AudioDescriptionRecord[]> {
  const results: AudioDescriptionRecord[] = [];

  for (const desc of params.descriptions) {
    const synth = await synthesizeDescriptionAudio({
      userId: params.userId,
      videoId: params.videoId,
      descriptionId: desc.descriptionId,
      text: desc.description,
      requiresDescription: desc.requiresDescription,
      voiceId: params.voiceId,
      speechRate: params.speechRate,
    });
    results.push({
      ...desc,
      audioObjectKey: synth.audioObjectKey,
      audioStatus: synth.status,
    });
  }

  return results;
}
