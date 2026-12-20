"use client";

/**
 * Speech and display preferences for the learning pages (after Aster's "Speech and display" panel): how much is
 * said, speaking rate, volume, voice, whether descriptions are spoken automatically, and high contrast.
 * Kept in localStorage for this browser; every spoken line goes through applyVoice().
 */
import { useSyncExternalStore } from "react";

export type Verbosity = "adaptive" | "full";
export type VoiceSettings = { verbosity: Verbosity; rate: number; volume: number; voice: string; auto: boolean; contrast: boolean };

const KEY = "drishti-voice";
export const DEFAULT_VOICE: VoiceSettings = { verbosity: "adaptive", rate: 1, volume: 1, voice: "", auto: true, contrast: false };

let current: VoiceSettings | undefined;
const listeners = new Set<() => void>();

function load(): VoiceSettings {
  try { return { ...DEFAULT_VOICE, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; }
  catch { return DEFAULT_VOICE; }
}

export function getVoiceSettings(): VoiceSettings {
  if (typeof window === "undefined") return DEFAULT_VOICE;
  current ??= load();
  return current;
}

function applyContrast(settings: VoiceSettings) {
  if (typeof document !== "undefined") document.documentElement.dataset.contrast = settings.contrast ? "high" : "";
}

export function setVoiceSettings(patch: Partial<VoiceSettings>) {
  current = { ...getVoiceSettings(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private mode */ }
  applyContrast(current);
  listeners.forEach(listener => listener());
}

export function useVoiceSettings(): VoiceSettings {
  return useSyncExternalStore(listener => {
    listeners.add(listener);
    applyContrast(getVoiceSettings());
    return () => { listeners.delete(listener); };
  }, getVoiceSettings, () => DEFAULT_VOICE);
}

/** Apply the learner's rate, volume and voice to an utterance before it is spoken. */
export function applyVoice(line: SpeechSynthesisUtterance) {
  const settings = getVoiceSettings();
  line.rate = settings.rate;
  line.volume = settings.volume;
  const chosen = settings.voice && speechSynthesis.getVoices().find(v => v.name === settings.voice);
  if (chosen) { line.voice = chosen; line.lang = chosen.lang; }
  return line;
}
