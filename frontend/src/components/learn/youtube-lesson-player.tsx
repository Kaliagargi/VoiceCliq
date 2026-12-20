"use client";

import { type RefObject, useEffect, useRef } from "react";
import { applyVoice } from "@/lib/voice-settings";

/** Narration for a natural pause in the speech, estimated by Gemini (ai/pipeline/contracts.py GapCue). */
export type GapCue = { id: string; gap_start_ms: number; gap_end_ms: number; text: string };
type Player = {
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number; getPlayerState(): number; pauseVideo(): void; playVideo(): void;
  getVolume(): number; setVolume(volume: number): void; destroy(): void;
};
type Youtube = { Player: new (el: HTMLElement, options: {
  videoId: string; events: { onStateChange(event: {data: number; target: Player}): void }
}) => Player };

const PLAYING = 1, PAUSED = 2, ENDED = 0;
/** Pauses at least this long are narrated over the lowered soundtrack; shorter ones by pausing the video. */
const LONG_GAP_MS = 15_000;
/** Gemini's pause times are about 1 s off at each end, so long-pause narration keeps clear of the edges. */
const EDGE_MS = 1_000;

/** When to start describing a pause, and when the video must be held if the description is still running. */
function placement(cue: GapCue) {
  if (cue.gap_end_ms - cue.gap_start_ms >= LONG_GAP_MS) {
    return { startAt: cue.gap_start_ms + EDGE_MS, holdAt: cue.gap_end_ms - EDGE_MS, stopFirst: false };
  }
  // Short pause: stop in its middle (safest against the timing error), describe, then carry on.
  const middle = Math.round((cue.gap_start_ms + cue.gap_end_ms) / 2);
  return { startAt: middle, holdAt: middle, stopFirst: true };
}

/**
 * YouTube player that describes the screen in the speaker's natural pauses (Gemini gap estimates).
 * Short pauses (< 15 s): the video stops, the description is read, and the video continues by itself.
 * Long pauses: the description is read over the lowered soundtrack; if it is still running when the pause
 * is about to end, the video waits for it.
 */
/** Lets the page drive the player for voice questions without its pause/play counting as the learner's. */
export type VideoHandle = { time(): number; busy(): boolean; pause(): void; play(): void; quiet(on: boolean): void; toggle(): boolean;
  seek(ms: number): void };

export function YouTubeLessonPlayer({ id, pause, cues, narrate, handleRef }: {
  id: string; pause: (ms: number) => void; cues: GapCue[]; narrate: boolean; handleRef?: RefObject<VideoHandle | undefined>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const callback = useRef(pause);
  const cueList = useRef(cues);
  const enabled = useRef(narrate);
  useEffect(() => { callback.current = pause; }, [pause]);
  useEffect(() => { cueList.current = [...cues].sort((a, b) => a.gap_start_ms - b.gap_start_ms); }, [cues]);
  useEffect(() => { enabled.current = narrate; if (!narrate) speechSynthesis.cancel(); }, [narrate]);
  useEffect(() => {
    const root = host.current!;
    if (!document.getElementById("youtube-api")) {
      const script = document.createElement("script");
      script.id = "youtube-api";
      script.src = "https://www.youtube.com/iframe_api";
      document.head.append(script);
    }
    let player: Player | undefined;
    let ownStateChanges = 0;   // pause/play calls made by the narrator, not the learner
    let last = -1;             // playback position at the previous tick, to detect crossings and seeks
    let speaking: { pauseAt: number; volume: number } | undefined;
    let held = false;
    let quiet = false;         // a voice question is in progress: no narration, no automatic resume
    const control = (action: "pauseVideo" | "playVideo") => { ownStateChanges++; player?.[action](); };
    const finish = () => {
      if (!speaking) return;
      player?.setVolume(speaking.volume);
      speaking = undefined;
      if (held && !quiet) { held = false; control("playVideo"); }
    };
    if (handleRef) handleRef.current = {
      time: () => (player && typeof player.getCurrentTime === "function" ? player.getCurrentTime() * 1000 : 0),
      busy: () => !!player && typeof player.getPlayerState === "function" && (player.getPlayerState() === PLAYING || held),
      pause: () => { if (player?.getPlayerState?.() === PLAYING) control("pauseVideo"); },
      play: () => { held = false; control("playVideo"); },
      quiet: on => { quiet = on; if (on) { held = false; last = -1; } },
      // The learner's own play/pause (S): not marked as the narrator's, so a pause refreshes the descriptions.
      seek: ms => { held = false; last = -1; speechSynthesis.cancel(); player?.seekTo(ms / 1000, true); player?.playVideo(); },
      toggle: () => {
        if (!player || typeof player.getPlayerState !== "function") return false;
        if (player.getPlayerState() === PLAYING || held) {
          held = false; speechSynthesis.cancel(); player.pauseVideo(); return false;
        }
        player.playVideo(); return true;
      },
    };
    const narrator = setInterval(() => {
      if (!player || typeof player.getPlayerState !== "function" || quiet) return;
      const playing = player.getPlayerState() === PLAYING;
      const now = player.getCurrentTime() * 1000;
      if (speaking) {
        if (playing && now >= speaking.pauseAt) { held = true; control("pauseVideo"); }
        return;
      }
      if (!playing) return;
      const seeked = last < 0 || now < last || now - last > 2000;
      const cue = seeked || !enabled.current ? undefined
        : cueList.current.find(c => { const at = placement(c).startAt; return at > last && at <= now; });
      last = now;
      if (!cue) return;
      const plan = placement(cue);
      speaking = { pauseAt: plan.holdAt, volume: player.getVolume() };
      if (plan.stopFirst) { held = true; control("pauseVideo"); }
      else player.setVolume(Math.min(speaking.volume, 20));
      const line = applyVoice(new SpeechSynthesisUtterance(cue.text));
      line.onend = finish;
      line.onerror = finish;
      speechSynthesis.cancel();
      speechSynthesis.speak(line);
    }, 200);
    const timer = setInterval(() => {
      const yt = (window as Window & { YT?: Youtube }).YT;
      if (!yt?.Player) return;
      clearInterval(timer);
      player = new yt.Player(root.appendChild(document.createElement("div")), {
        videoId: id, events: { onStateChange(e) {
          if (ownStateChanges > 0 && (e.data === PAUSED || e.data === PLAYING)) { ownStateChanges--; return; }
          if (e.data === PAUSED || e.data === ENDED) callback.current(Math.floor(e.target.getCurrentTime()*1000));
          if (e.data === PLAYING) callback.current(-1);
        } },
      });
    }, 200);
    return () => { clearInterval(timer); clearInterval(narrator); speechSynthesis.cancel(); player?.destroy(); };
  }, [id, handleRef]);
  return <div ref={host} className="aspect-video [&_iframe]:h-full [&_iframe]:w-full" />;
}

