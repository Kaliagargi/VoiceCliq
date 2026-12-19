import type { AudioDescription } from "@/types/api";

/**
 * Normalizes, deduplicates, and sorts audio descriptions by timestamp.
 * Filters out descriptions explicitly marked as not required.
 */
export function normalizeDescriptions(descriptions: AudioDescription[]): AudioDescription[] {
  const seen = new Set<string>();
  const valid: AudioDescription[] = [];

  for (const desc of descriptions) {
    if (!desc.requiresDescription) continue;
    const dedupKey = `${desc.descriptionId}:${Math.round(desc.timestamp * 10)}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    valid.push(desc);
  }

  return valid.sort((a, b) => a.timestamp - b.timestamp || b.importance - a.importance);
}

/**
 * Finds descriptions that should be queued when the video playback head advances
 * from previousTime to currentTime. Never relies on independent drifting timers.
 */
export function findTriggeredDescriptions(params: {
  descriptions: AudioDescription[];
  previousTime: number;
  currentTime: number;
  playedIds: Set<string>;
  toleranceSeconds?: number;
}): AudioDescription[] {
  const { descriptions, previousTime, currentTime, playedIds, toleranceSeconds = 1.25 } = params;

  // Backward or large forward jump is a user seek — handled separately by resetOnSeek
  if (currentTime < previousTime || currentTime - previousTime > 3.5) {
    return [];
  }

  return descriptions.filter((desc) => {
    if (playedIds.has(desc.descriptionId)) return false;
    const crossedTimestamp = desc.timestamp > previousTime && desc.timestamp <= currentTime;
    const withinStartWindow =
      previousTime === 0 && desc.timestamp >= 0 && desc.timestamp <= currentTime + toleranceSeconds && currentTime >= desc.timestamp;
    return crossedTimestamp || withinStartWindow;
  });
}

/**
 * Computes which description IDs lie strictly before the seek target so seeking
 * forward does not flood the user with past descriptions, while seeking backward
 * allows those descriptions to play again naturally.
 */
export function computePlayedIdsForSeek(
  descriptions: AudioDescription[],
  seekTime: number,
  graceWindowSeconds = 0.5
): Set<string> {
  const played = new Set<string>();
  for (const desc of descriptions) {
    if (desc.timestamp < seekTime - graceWindowSeconds) {
      played.add(desc.descriptionId);
    }
  }
  return played;
}

/**
 * Finds the active description overlapping the current playback timestamp.
 */
export function findActiveDescription(
  descriptions: AudioDescription[],
  currentTime: number
): AudioDescription | null {
  for (let i = descriptions.length - 1; i >= 0; i--) {
    const desc = descriptions[i];
    const end = desc.endTimestamp > desc.timestamp ? desc.endTimestamp : desc.timestamp + 6;
    if (currentTime >= desc.timestamp && currentTime <= end) {
      return desc;
    }
  }
  return null;
}

/**
 * Returns the previous and next description indices relative to the current time.
 */
export function findAdjacentDescriptions(
  descriptions: AudioDescription[],
  currentTime: number
): { prev: AudioDescription | null; next: AudioDescription | null } {
  let prev: AudioDescription | null = null;
  let next: AudioDescription | null = null;

  for (const desc of descriptions) {
    if (desc.timestamp < currentTime - 1.0) {
      prev = desc;
    } else if (!next && desc.timestamp > currentTime + 0.5) {
      next = desc;
    }
  }

  return { prev, next };
}
