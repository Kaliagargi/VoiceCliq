import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computePlayedIdsForSeek,
  findActiveDescription,
  findAdjacentDescriptions,
  findTriggeredDescriptions,
  normalizeDescriptions,
} from "../src/lib/audio-sync";
import type { AudioDescription } from "../src/types/api";

const sample: AudioDescription[] = [
  {
    descriptionId: "d2",
    videoId: "v1",
    timestamp: 45,
    endTimestamp: 52,
    description: "Graph showing linear relationship",
    visualType: "graph",
    confidence: 0.95,
    importance: 0.9,
    requiresDescription: true,
    reason: "Visual gap",
    audioStatus: "ready",
  },
  {
    descriptionId: "d1",
    videoId: "v1",
    timestamp: 12,
    endTimestamp: 18,
    description: "Title slide",
    visualType: "slide_text",
    confidence: 0.9,
    importance: 0.8,
    requiresDescription: true,
    reason: "Visual gap",
    audioStatus: "ready",
  },
  {
    descriptionId: "d_skip",
    videoId: "v1",
    timestamp: 30,
    endTimestamp: 35,
    description: "Talking head",
    visualType: "scene",
    confidence: 0.8,
    importance: 0.1,
    requiresDescription: false,
    reason: "Not needed",
    audioStatus: "skipped",
  },
];

describe("audio-sync engine", () => {
  it("normalizes, filters rejected, and sorts by timestamp", () => {
    const out = normalizeDescriptions([...sample, sample[0]]);
    assert.deepEqual(
      out.map((d) => d.descriptionId),
      ["d1", "d2"]
    );
  });

  it("triggers descriptions exactly when crossing their timestamp", () => {
    const normalized = normalizeDescriptions(sample);
    const played = new Set<string>();
    const hit = findTriggeredDescriptions({
      descriptions: normalized,
      previousTime: 11.5,
      currentTime: 12.2,
      playedIds: played,
    });
    assert.equal(hit.length, 1);
    assert.equal(hit[0].descriptionId, "d1");
  });

  it("ignores large seeks when detecting triggers and resets played IDs cleanly", () => {
    const normalized = normalizeDescriptions(sample);
    const hit = findTriggeredDescriptions({
      descriptions: normalized,
      previousTime: 5,
      currentTime: 46,
      playedIds: new Set(),
    });
    assert.equal(hit.length, 0);

    const playedAfterSeek = computePlayedIdsForSeek(normalized, 40);
    assert.equal(playedAfterSeek.has("d1"), true);
    assert.equal(playedAfterSeek.has("d2"), false);
  });

  it("finds active and adjacent descriptions accurately", () => {
    const normalized = normalizeDescriptions(sample);
    assert.equal(findActiveDescription(normalized, 15)?.descriptionId, "d1");
    assert.equal(findActiveDescription(normalized, 25), null);
    const adj = findAdjacentDescriptions(normalized, 25);
    assert.equal(adj.prev?.descriptionId, "d1");
    assert.equal(adj.next?.descriptionId, "d2");
  });
});

describe("processing stages and null confidence", () => {
  it("reports real stage steps instead of percentages", async () => {
    const { describeStage } = await import("../src/lib/processing-stages");
    assert.deepEqual(describeStage("transcribing"), { step: 4, total: 7, label: "Transcribing speech" });
    assert.equal(describeStage("unknown_stage").step, 1);
  });

  it("keeps descriptions whose confidence is null (provider gave none)", () => {
    const items = normalizeDescriptions([
      {
        descriptionId: "d1",
        videoId: "v",
        timestamp: 3,
        endTimestamp: 6,
        description: "A graph appears.",
        visualType: "graph",
        confidence: null,
        importance: 1,
        requiresDescription: true,
        reason: "gap",
        audioStatus: "ready",
        playbackPolicy: "pause_video",
        reviewState: "automatic",
      },
    ]);
    assert.equal(items.length, 1);
  });
});
