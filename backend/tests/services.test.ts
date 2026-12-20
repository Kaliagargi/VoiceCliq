import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { resetConfigCache } from "../src/config/env";
import { memoryStore } from "../src/repositories/memory.store";
import { normalizeTranscribeOutput } from "../src/services/transcribe.service";
import { chunkTextForPolly } from "../src/utils/retry";
import {
  buildUploadObjectKey,
  sanitizeFilename,
  validateAndResolveExtension,
} from "../src/utils/sanitize";
import { synthesizeDescriptionAudio } from "../src/services/polly.service";
import { requestTutorAnswer, requestVideoAnalysis } from "../src/services/ai-client.service";

process.env.NODE_ENV = "test";
process.env.AUTH_MODE = "mock";
process.env.USE_MOCK_AWS = "true";
process.env.USE_MOCK_AI = "true";

describe("Sanitization and S3 key utilities", () => {
  beforeEach(() => {
    resetConfigCache();
    memoryStore.clear();
  });

  it("strips path traversal sequences from filenames", () => {
    assert.equal(sanitizeFilename("../../etc/passwd.mp4"), "passwd.mp4");
    assert.equal(sanitizeFilename("C:\\Users\\test\\my lecture (1).mp4"), "my_lecture_1_.mp4");
  });

  it("builds compliant S3 upload keys", () => {
    const key = buildUploadObjectKey("development", "usr_abc", "vid_123", "mp4");
    assert.equal(key, "uploads/development/usr_abc/vid_123/original.mp4");
  });

  it("rejects unsupported video mime types", () => {
    assert.throws(() => validateAndResolveExtension("malware.exe", "application/x-msdownload"));
  });
});

describe("Transcribe normalization", () => {
  it("normalizes audio_segments with speaker labels", () => {
    const doc = normalizeTranscribeOutput({
      videoId: "vid_1",
      language: "en-US",
      raw: {
        results: {
          transcripts: [{ transcript: "Hello world. Second sentence." }],
          audio_segments: [
            { id: 0, start_time: "0.0", end_time: "2.5", transcript: "Hello world.", speaker_label: "spk_0" },
            { id: 1, start_time: "2.6", end_time: "5.1", transcript: "Second sentence.", speaker_label: "spk_1" },
          ],
        },
      },
    });
    assert.equal(doc.segments.length, 2);
    assert.equal(doc.segments[0].speaker, "spk_0");
    assert.equal(doc.segments[1].startTime, 2.6);
  });

  it("groups word items when audio_segments are absent", () => {
    const doc = normalizeTranscribeOutput({
      videoId: "vid_2",
      language: "en-US",
      raw: {
        results: {
          transcripts: [{ transcript: "Linear graph." }],
          items: [
            { type: "pronunciation", start_time: "1.0", end_time: "1.4", alternatives: [{ content: "Linear", confidence: "0.99" }] },
            { type: "pronunciation", start_time: "1.5", end_time: "1.9", alternatives: [{ content: "graph", confidence: "0.95" }] },
            { type: "punctuation", alternatives: [{ content: "." }] },
          ],
        },
      },
    });
    assert.equal(doc.segments.length, 1);
    assert.equal(doc.segments[0].text, "Linear graph.");
    assert.equal(doc.segments[0].confidence, 0.97);
  });
});

describe("Polly TTS helpers", () => {
  beforeEach(() => {
    resetConfigCache();
    memoryStore.clear();
  });

  it("chunks long descriptions safely under Polly limits", () => {
    const text = "This is a detailed educational sentence. ".repeat(120);
    const chunks = chunkTextForPolly(text, 1000);
    assert.ok(chunks.length > 1);
    for (const chunk of chunks) {
      assert.ok(chunk.length <= 1000);
    }
  });

  it("skips TTS synthesis for rejected descriptions", async () => {
    const result = await synthesizeDescriptionAudio({
      userId: "usr_1",
      videoId: "vid_1",
      descriptionId: "desc_skip",
      text: "Presenter speaking to camera",
      requiresDescription: false,
    });
    assert.equal(result.status, "skipped");
    assert.equal(result.audioObjectKey, undefined);
  });

  it("generates mock audio key for accepted descriptions", async () => {
    const result = await synthesizeDescriptionAudio({
      userId: "usr_1",
      videoId: "vid_1",
      descriptionId: "desc_ok",
      text: "Graph showing velocity vs time",
      requiresDescription: true,
    });
    assert.equal(result.status, "ready");
    assert.ok(result.audioObjectKey?.endsWith("/audio/desc_ok.mp3"));
  });
});

describe("AI service integration boundary", () => {
  beforeEach(() => {
    resetConfigCache();
  });

  it("validates video analysis input & mock fixture output against contract schemas", async () => {
    const output = await requestVideoAnalysis({
      schemaVersion: "1.1",
      jobId: "job_test",
      videoId: "vid_test",
      duration: 120,
      language: "en-US",
      transcriptObjectKey: "processed/test/transcript.json",
      source: { objectKey: "uploads/test/user/vid_test/original.mp4", contentType: "video/mp4" },
      frames: [{ timestamp: 12.5, objectKey: "processed/test/f1.jpg", frameIndex: 0 }],
      analysisConfig: {
        detectVisualGaps: true,
        generateDescriptions: true,
        confidenceThreshold: 0.75,
      },
    });
    assert.equal(output.schemaVersion, "1.1");
    assert.equal(output.provider?.review, "fixture", "fixture output must be labelled as fixture data");
    assert.equal(output.jobId, "job_test");
    assert.equal(output.videoId, "vid_test");
    assert.ok(output.descriptions.length > 0);
  });

  it("validates tutor request & mock fixture response against contract schemas", async () => {
    const response = await requestTutorAnswer({
      schemaVersion: "1.0",
      conversationId: "conv_test",
      videoId: "vid_test",
      question: "What is shown on the chart?",
      currentTimestamp: 45,
      context: {
        nearbyTranscript: [],
        nearbyDescriptions: [],
      },
      history: [],
    });
    assert.equal(response.schemaVersion, "1.0");
    assert.equal(response.conversationId, "conv_test");
    assert.ok(response.answer.length > 0);
  });
});
