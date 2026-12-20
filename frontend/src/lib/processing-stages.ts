/**
 * Ordered stages the backend actually records for an uploaded video. The UI shows the
 * current step rather than a percentage, because the work per stage varies widely and a
 * percentage would be invented.
 */
export const PROCESSING_STAGES = [
  { id: "queued", label: "Waiting to start" },
  { id: "downloading", label: "Fetching the uploaded video" },
  { id: "extracting_media", label: "Extracting audio and key frames" },
  { id: "transcribing", label: "Transcribing speech" },
  { id: "awaiting_ai_analysis", label: "Analysing visuals and finding gaps in the narration" },
  { id: "validating_descriptions", label: "Checking generated descriptions" },
  { id: "synthesizing_audio", label: "Recording spoken descriptions" },
] as const;

export function describeStage(stage: string | undefined): { step: number; total: number; label: string } {
  const index = PROCESSING_STAGES.findIndex((s) => s.id === stage);
  const total = PROCESSING_STAGES.length;
  if (index < 0) return { step: 1, total, label: "Preparing" };
  return { step: index + 1, total, label: PROCESSING_STAGES[index].label };
}
