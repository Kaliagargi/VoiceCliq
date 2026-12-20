import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deduplicateAndCapFrames, parseShowinfoTimestamps } from "../src/processors/frame.processor";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { buildManifest, contentTypeFor } from "../src/processors/manifest.processor";
import { PermanentJobError, waitForTranscript } from "../src/index";

describe("video-worker processors", () => {
  it("parses accurate timestamps from FFmpeg showinfo stderr output", () => {
    const stderr = [
      "[Parsed_showinfo_2] n:   0 pts:    0 pts_time:0       pos:   48",
      "[Parsed_showinfo_2] n:   1 pts: 1250 pts_time:12.502  pos: 1024",
      "[Parsed_showinfo_2] n:   2 pts: 4550 pts_time:45.5    pos: 2048",
    ].join("\n");
    assert.deepEqual(parseShowinfoTimestamps(stderr), [0, 12.5, 45.5]);
  });

  it("deduplicates identical frames and caps count evenly", () => {
    const input = [
      { frameIndex: 0, timestamp: 0, localPath: "f0.jpg", hash: "aaa" },
      { frameIndex: 1, timestamp: 5, localPath: "f1.jpg", hash: "aaa" },
      { frameIndex: 2, timestamp: 10, localPath: "f2.jpg", hash: "bbb" },
      { frameIndex: 3, timestamp: 15, localPath: "f3.jpg", hash: "ccc" },
      { frameIndex: 4, timestamp: 20, localPath: "f4.jpg", hash: "ddd" },
    ];
    const result = deduplicateAndCapFrames(input, 3);
    assert.equal(result.deduplicatedCount, 1);
    assert.equal(result.frames.length, 3);
    assert.equal(result.frames[0].timestamp, 0);
    assert.equal(result.frames[2].timestamp, 20);
  });

  it("builds contract-compliant VideoAnalysisManifest", () => {
    const manifest = buildManifest({
      job: {
        jobId: "job_1",
        videoId: "vid_1",
        userId: "usr_1",
        originalObjectKey: "uploads/dev/usr_1/vid_1/original.mp4",
        language: "en-US",
        topic: "Calculus",
        idempotencyKey: "vid_1-job_1",
      },
      probe: {
        duration: 300,
        width: 1920,
        height: 1080,
        codec: "h264",
        fps: 30,
        hasAudio: true,
        audioCodec: "aac",
        sampleRate: 48000,
        fileSizeBytes: 5_000_000,
      },
      transcriptObjectKey: "processed/dev/usr_1/vid_1/transcript.json",
      frames: [{ frameIndex: 0, timestamp: 12.5, localPath: "f0.jpg", objectKey: "processed/dev/usr_1/vid_1/frames/f0.jpg" }],
      audioObjectKey: "processed/dev/usr_1/vid_1/audio/extracted.wav",
      thumbnailObjectKey: "processed/dev/usr_1/vid_1/thumbnail.jpg",
      extractedCount: 10,
      deduplicatedCount: 2,
    });
    assert.equal(manifest.schemaVersion, "1.1");
    assert.deepEqual(manifest.source, {
      objectKey: "uploads/dev/usr_1/vid_1/original.mp4",
      contentType: "video/mp4",
    });
    assert.equal(manifest.frames.length, 1);
    assert.equal(manifest.metadata.resolution, "1920x1080");
    assert.equal(manifest.metadata.hasAudio, true);
  });
});

describe("worker to backend transcription handshake", () => {
  async function withBackend(
    replies: Array<{ status: number; body: unknown }>,
    run: (calls: Array<{ path?: string; key?: string; body: unknown }>) => Promise<void>
  ) {
    const calls: Array<{ path?: string; key?: string; body: unknown }> = [];
    const server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        calls.push({ path: req.url, key: req.headers["x-internal-api-key"] as string, body: JSON.parse(raw) });
        const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
        res.writeHead(reply.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    process.env.BACKEND_CALLBACK_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/internal`;
    process.env.INTERNAL_API_KEY = "test-internal-key";
    try {
      await run(calls);
    } finally {
      server.close();
    }
  }

  it("polls until the transcript is ready and authenticates every call", async () => {
    await withBackend(
      [
        { status: 200, body: { data: { status: "IN_PROGRESS" } } },
        { status: 200, body: { data: { status: "COMPLETED", transcriptObjectKey: "processed/t.json" } } },
      ],
      async (calls) => {
        const key = await waitForTranscript("job_1", "processed/a.wav", async () => {});
        assert.equal(key, "processed/t.json");
        assert.equal(calls.length, 2);
        assert.equal(calls[0].path, "/api/internal/pipeline/transcription");
        assert.equal(calls[0].key, "test-internal-key");
        assert.deepEqual(calls[0].body, { jobId: "job_1", audioObjectKey: "processed/a.wav" });
      }
    );
  });

  it("treats a failed transcription as permanent and backend errors as retryable", async () => {
    await withBackend([{ status: 200, body: { data: { status: "FAILED", errorMessage: "bad audio" } } }], async () => {
      await assert.rejects(waitForTranscript("job_1", undefined, async () => {}), PermanentJobError);
    });
    await withBackend([{ status: 503, body: { error: { code: "X", message: "down" } } }], async () => {
      await assert.rejects(waitForTranscript("job_1", undefined, async () => {}), /down/);
    });
  });

  it("maps container extensions to analysis content types", () => {
    assert.equal(contentTypeFor("a/b/original.webm"), "video/webm");
    assert.equal(contentTypeFor("a/b/original.MOV"), "video/quicktime");
    assert.equal(contentTypeFor("a/b/original.mp4"), "video/mp4");
  });
});
