"use client";

import { useCallback, useEffect, useRef } from "react";
import {
  computePlayedIdsForSeek,
  findActiveDescription,
  findAdjacentDescriptions,
  findTriggeredDescriptions,
  normalizeDescriptions,
} from "@/lib/audio-sync";
import type { AudioDescription } from "@/types/api";

interface UseAudioDescriptionSyncOptions {
  descriptions: AudioDescription[];
  enabled: boolean;
  autoPlay: boolean;
  volume: number;
  speechRate: number;
  currentTime: number;
  isPlaying: boolean;
}

/**
 * Synchronizes Amazon Polly audio descriptions directly to the HTMLVideoElement
 * playback clock without independent drifting timers. Uses Web Speech API only as
 * a graceful fallback if a description has no playable Polly MP3 audio URL.
 */
export function useAudioDescriptionSync({
  descriptions,
  enabled,
  autoPlay,
  volume,
  speechRate,
  currentTime,
  isPlaying,
}: UseAudioDescriptionSyncOptions) {
  const normalized = normalizeDescriptions(descriptions);
  const playedIdsRef = useRef<Set<string>>(new Set());
  const prevTimeRef = useRef<number>(0);
  const queueRef = useRef<AudioDescription[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const speakingRef = useRef<boolean>(false);
  const activeSpokenRef = useRef<AudioDescription | null>(null);

  const stopPlayback = useCallback(() => {
    queueRef.current = [];
    speakingRef.current = false;
    activeSpokenRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const playNextRef = useRef<() => void>(() => {});

  const playNextInQueue = useCallback(() => {
    if (speakingRef.current) return;
    const next = queueRef.current.shift();
    if (!next) {
      activeSpokenRef.current = null;
      return;
    }

    speakingRef.current = true;
    activeSpokenRef.current = next;

    const finish = () => {
      speakingRef.current = false;
      activeSpokenRef.current = null;
      playNextRef.current();
    };

    const speakFallback = () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(next.description);
          utterance.volume = Math.min(1, Math.max(0, volume));
          utterance.rate = Math.min(2, Math.max(0.5, speechRate));
          utterance.onend = finish;
          utterance.onerror = finish;
          window.speechSynthesis.speak(utterance);
          return;
        } catch {
          // Fall through
        }
      }
      finish();
    };

    if (next.audioUrl && next.audioStatus === "ready") {
      try {
        if (!audioRef.current) {
          audioRef.current = new Audio();
        }
        const audio = audioRef.current;
        audio.src = next.audioUrl;
        audio.volume = Math.min(1, Math.max(0, volume));
        audio.playbackRate = Math.min(2, Math.max(0.5, speechRate));
        audio.onended = finish;
        audio.onerror = speakFallback;
        audio.play().catch(speakFallback);
      } catch {
        speakFallback();
      }
    } else {
      speakFallback();
    }
  }, [volume, speechRate]);

  useEffect(() => {
    playNextRef.current = playNextInQueue;
  }, [playNextInQueue]);

  // Keep live volume/rate aligned
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = Math.min(1, Math.max(0, volume));
      audioRef.current.playbackRate = Math.min(2, Math.max(0.5, speechRate));
    }
  }, [volume, speechRate]);

  // Stop speaking if disabled or video paused
  useEffect(() => {
    if (!enabled) {
      stopPlayback();
    } else if (!isPlaying && audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
  }, [enabled, isPlaying, stopPlayback]);

  // Cleanup on unmount
  useEffect(() => {
    return () => stopPlayback();
  }, [stopPlayback]);

  // Main clock-driven sync tick
  useEffect(() => {
    const prev = prevTimeRef.current;
    prevTimeRef.current = currentTime;

    if (!enabled || !autoPlay || !isPlaying || normalized.length === 0) return;

    const triggered = findTriggeredDescriptions({
      descriptions: normalized,
      previousTime: prev,
      currentTime,
      playedIds: playedIdsRef.current,
    });

    if (triggered.length > 0) {
      for (const desc of triggered) {
        playedIdsRef.current.add(desc.descriptionId);
        queueRef.current.push(desc);
      }
      playNextInQueue();
    }
  }, [currentTime, enabled, autoPlay, isPlaying, normalized, playNextInQueue]);

  const handleSeek = useCallback(
    (seekTime: number) => {
      stopPlayback();
      prevTimeRef.current = seekTime;
      playedIdsRef.current = computePlayedIdsForSeek(normalized, seekTime);
    },
    [normalized, stopPlayback]
  );

  const replayDescription = useCallback(
    (desc: AudioDescription) => {
      stopPlayback();
      playedIdsRef.current.add(desc.descriptionId);
      queueRef.current = [desc];
      playNextInQueue();
    },
    [playNextInQueue, stopPlayback]
  );

  const activeDescription = findActiveDescription(normalized, currentTime);
  const adjacent = findAdjacentDescriptions(normalized, currentTime);

  return {
    descriptions: normalized,
    activeDescription,
    previousDescription: adjacent.prev,
    nextDescription: adjacent.next,
    handleSeek,
    replayDescription,
    stopPlayback,
  };
}
