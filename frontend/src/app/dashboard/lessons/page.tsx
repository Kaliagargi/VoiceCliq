"use client";

import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { isAxiosError } from "axios";
import { Check, ChevronLeft, ChevronRight, Eye, FileText, Image as ImageIcon, MessageCircle, Mic, Pause, Play, Sigma,
  Sparkles, Table, Target, Video as VideoIcon, Volume2 } from "lucide-react";
import { Input } from "@/components/ui";
import { AnalysisProgress, Key, MicroLabel, Panel, PillButton, Segmented, SkeletonLines, StatusPill, Waveform } from "@/components/learn/widgets";
import { cn } from "@/lib/utils";
import { applyVoice, useVoiceSettings } from "@/lib/voice-settings";
import { PresetQuestions, SpeechPanel } from "@/components/learn/speech-panel";
import api from "@/services/api";
import { useAuthStore } from "@/stores/auth.store";

// Empty string = same origin (Profile A host serves /lessons behind the same CloudFront domain).
const baseURL = (process.env.NEXT_PUBLIC_LESSON_API ?? "http://localhost:8000").replace(/\/$/, "");
type Entry = { id: string; title: string; approved: boolean };
type Block = { id: string; kind?: string; text?: string; description?: string; observed_ms?: number; category?: string;
  schedule?: { policy?: string } };
type Lesson = {
  mode: string; warnings?: string[];
  pending?: {key: string; page?: number; candidate: Record<string, unknown>}[];
  lesson_id: string; approved: boolean; notice: string; video_id?: string;
  pages?: { page: number; blocks: Block[] }[]; moments?: Block[]; gap_cues?: GapCue[];
};
/** Narration for a natural pause in the speech, estimated by Gemini (ai/pipeline/contracts.py GapCue). */
type GapCue = { id: string; gap_start_ms: number; gap_end_ms: number; text: string };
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
type VideoHandle = { time(): number; busy(): boolean; pause(): void; play(): void; quiet(on: boolean): void; toggle(): boolean;
  seek(ms: number): void };

function Video({ id, pause, cues, narrate, handleRef }: {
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

let audio: AudioContext | undefined;
/** Short sine tones made in the browser (no audio files). */
function tone(frequencies: number[], spacing = 0.12, volume = 0.15) {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    frequencies.forEach((frequency, i) => {
      const start = ctx.currentTime + i * spacing;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(volume, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.4);
    });
  } catch { /* no audio output */ }
}
/** "Ting": the end of a described extraction, an answer, or the whole reading. */
const ting = () => { tone([1318.5]); return new Promise<void>(done => setTimeout(done, 450)); };
/** Rising two notes: the microphone is listening. Falling: it has stopped. */
const listeningTone = () => tone([660, 880], 0.1);
const stoppedTone = () => tone([880, 660], 0.1);
/** Quiet tick while waiting for an answer. */
const workingTick = () => tone([440], 0, 0.04);

function speak(text: string) {
  return new Promise<void>(done => {
    const line = applyVoice(new SpeechSynthesisUtterance(text));
    line.onend = () => done();
    line.onerror = () => done();
    speechSynthesis.speak(line);
  });
}

const EXTRACTED: Record<string, string> = { equation: "Equation", figure: "Diagram", table: "Table", image: "Image" };
/** Gemini's reading script (ai/lesson_script.py): what to say for each block, written from the blocks and the graph. */
type Script = { blocks: Record<string, { say: string; part_of?: string }>; failed?: boolean };

/**
 * What the reader says for a block. With a script, Gemini's wording ("" = not read on its own, e.g. an axis tick);
 * without one, the block's text, or its description for equations, diagrams and tables.
 */
function spoken(b: Block, script?: Script) {
  const extracted = !((b.kind === "text" || b.kind === "heading") && !!b.text);
  const written = script?.blocks[b.id];
  if (written) return { text: written.say, extracted };
  return extracted ? { text: `${EXTRACTED[b.kind ?? ""] ?? "Described"}. ${b.description || b.text || ""}`, extracted }
    : { text: b.text!, extracted };
}

function PageImage({ id, page }: { id: string; page: number }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let url = "";
    let active = true;
    api.get("/lessons/"+id+"/pages/"+page, { baseURL, responseType: "blob" }).then(res => {
      if (active) { url = URL.createObjectURL(res.data); setSrc(url); }
    }).catch(() => { if (active) setSrc("error"); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [id, page]);
  if (src === "error") return <p>Page {page} preview unavailable.</p>;
  // eslint-disable-next-line @next/next/no-img-element -- authenticated blob URL, not an optimisable static image
  return src ? <img src={src} alt={`Worksheet page ${page}`} className="mx-auto max-h-[55vh] w-auto rounded border bg-white" /> : <p>Loading page {page}…</p>;
}

function Worksheet({ id }: { id: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let url = "";
    let active = true;
    api.get("/lessons/"+id+"/pdf", { baseURL, responseType: "blob" }).then(res => {
      if (active) {
        url = URL.createObjectURL(res.data);
        setSrc(url);
      }
    }).catch(() => { if (active) setSrc("error"); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [id]);
  if (src === "error") return <p>Worksheet preview unavailable.</p>;
  return src ? <iframe title="Original worksheet" className="h-96 w-full" src={src} /> : null;
}

type Answer = { answer?: string; clarification?: string; citations: {page?: number; block_id?: string; time_ms: number}[] };

/** Re-encode a browser recording as 16 kHz mono 16-bit WAV, the format the AI service transcribes. */
async function toWav(recording: Blob) {
  const context = new AudioContext();
  const decoded = await context.decodeAudioData(await recording.arrayBuffer()).finally(() => void context.close());
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * 16000)), 16000);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const pcm = (await offline.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const ascii = (at: number, text: string) => [...text].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF"); out.setUint32(4, 36 + pcm.length * 2, true); ascii(8, "WAVE"); ascii(12, "fmt ");
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, 16000, true);
  out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); ascii(36, "data");
  out.setUint32(40, pcm.length * 2, true);
  pcm.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return new Blob([out], { type: "audio/wav" });
}

/**
 * Record the microphone until stop() (at most 60 s); result resolves with the question as text. The AI service
 * transcribes it (local Whisper, or Gemini), so asking by voice does not depend on the browser's own recogniser.
 * result rejects with "microphone" if the microphone is blocked or missing.
 */
function listen() {
  let stopRequested = false;
  let stopNow = () => {};
  const result = (async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch { throw new Error("microphone"); }
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise<void>(done => { recorder.onstop = () => done(); });
    recorder.start();
    stopNow = () => { if (recorder.state !== "inactive") recorder.stop(); };
    const limit = setTimeout(stopNow, 60_000);
    if (stopRequested) stopNow();
    await stopped;
    clearTimeout(limit);
    stream.getTracks().forEach(track => track.stop());
    if (!chunks.length) return "";
    let wav: Blob;
    try { wav = await toWav(new Blob(chunks, { type: recorder.mimeType })); } catch { return ""; }
    const form = new FormData();
    form.append("audio", wav, "question.wav");
    const { data } = await api.post<{ text: string }>("/lessons/transcribe", form,
      { baseURL, timeout: 120000, headers: { "Content-Type": undefined } });
    return data.text ?? "";
  })();
  return { stop() { stopRequested = true; stopNow(); }, result };
}

function answerText(data: Answer, aloud = false) {
  const sources = [...new Set(data.citations.map(c => c.page
    ? (aloud ? "page "+c.page : "Page "+c.page+" · "+c.block_id) : c.time_ms/1000+" seconds"))];
  const answer = data.clarification || data.answer || "I can’t verify that from the selected material.";
  if (data.clarification || !sources.length) return answer;
  return aloud ? `${answer}. Source: ${sources.join(", ")}.` : [answer, ...sources].join(" · ");
}

/** Pipeline stage names (ai/pipeline progress callbacks) grouped into the steps shown while a lesson is analysed. */
const ANALYSIS_STEPS = {
  video: [
    { label: "Finding the video", stages: ["queued", "resolve_video"] },
    { label: "Watching the video, section by section", stages: ["observe_video", "observe_window"] },
    { label: "Matching what is shown with what is said", stages: ["align_observations", "review_video_evidence", "decide_and_describe"] },
    { label: "Finding the speaker's natural pauses", stages: ["estimate_gaps", "review_gap_narration"] },
    { label: "Building the lesson", stages: ["publish_video", "validate_lesson", "publish_lesson"] },
  ],
  pdf: [
    { label: "Reading the PDF", stages: ["queued", "read_pdf", "extract_native_text"] },
    { label: "Looking at every page, its equations and diagrams", stages: ["inspect_page", "inspect_figures_and_scans"] },
    { label: "Building the knowledge graph", stages: ["build_pdf_graph"] },
    { label: "Publishing the lesson", stages: ["publish_revision", "validate_lesson", "publish_lesson"] },
  ],
};

/** Quick questions for the tutor (keys 1 to 8), after Aster's numbered prompts. */
/** Wall-clock time, for event handlers only. */
const now = () => Date.now();

const PRESETS = {
  video: ["What's on screen?", "Describe the diagram", "Explain the formula", "Read the text on screen",
    "Say it more simply", "Why does this matter?", "What changed?", "What comes next?"],
  pdf: ["What is this?", "Describe the diagram", "Explain the formula", "Read this aloud",
    "Say it more simply", "Why does this matter?", "Where is the minimum?", "Compare the curves"],
};

export default function Lessons() {
  const prefillUrl = useSearchParams().get("url") ?? "";
  const user = useAuthStore(s => s.user);
  const reviewer = user?.role === "admin" || user?.role === "educator";
  const [entries, list] = useState<Entry[]>([]);
  const [lesson, show] = useState<Lesson>();
  const [ms, time] = useState(0);
  const [item, select] = useState("");
  const [input, type] = useState("");
  const [prompt, practice] = useState("");
  const [message, say] = useState("");
  const [busy, setBusy] = useState(false);
  const settings = useVoiceSettings();
  // Adaptive: speak in the speaker's natural pauses. Full explanation: a separate loop pauses at every description.
  const narrate = settings.auto && settings.verbosity === "adaptive";
  const [heard, setHeard] = useState<Set<string>>(new Set());
  const markHeard = (id: string) => setHeard(prev => prev.has(id) ? prev : new Set(prev).add(id));
  const [explanations, setExplanations] = useState<Record<number, string>>({});
  const explainCache = useRef<Record<number, string>>({});
  const [explaining, setExplaining] = useState<{ mode: "page" | "auto" | "follow"; page: number; thinking: boolean }>();
  const explainToken = useRef(0);
  const [follow, setFollow] = useState(false);
  const [summary, setSummary] = useState("");
  const [summarising, setSummarising] = useState(false);
  const worksheetRef = useRef<HTMLElement>(null);
  const [reading, setReading] = useState(false);
  const [viewPage, setViewPage] = useState(1);
  const readToken = useRef(0);
  const cursor = useRef(0);
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  const keysUp = useRef<(e: KeyboardEvent) => void>(() => {});
  const voice = useRef<{ stop(): void; result: Promise<string>; target: string; since: number; ms?: number; resume?: boolean }>(undefined);
  const player = useRef<VideoHandle>(undefined);
  const dictation = useRef<{ stop(): void }>(undefined);
  const [dictating, setDictating] = useState(false);
  const [listening, setListening] = useState(false);
  const [script, setScript] = useState<Script>();
  const [speakingId, setSpeakingId] = useState("");
  const [history, setHistory] = useState<{ id: number; question: string; answer: string }[]>([]);
  const [tab, setTab] = useState<"ask" | "practice">("ask");
  const [analysis, setAnalysis] = useState<{ kind: "video" | "pdf"; active: number; detail: string; elapsed: number }>();

  /** Poll the AI service for the stage a new lesson has reached, until stop() is called. */
  function watchAnalysis(job: string, kind: "video" | "pdf") {
    const steps = ANALYSIS_STEPS[kind];
    const started = now();
    let active = 0;
    let detail = "";
    setAnalysis({ kind, active, detail, elapsed: 0 });
    const timer = setInterval(() => {
      api.get<{ stage?: string; count?: number }>("/lessons/progress/"+job, { baseURL }).then(({ data }) => {
        const at = steps.findIndex(step => step.stages.includes(data.stage ?? ""));
        if (at >= active) {  // re-running cached stages while publishing must not move the bar back
          active = at;
          detail = data.stage === "observe_window" || data.stage === "inspect_page" ? `${data.stage === "inspect_page" ? "page" : "section"} ${data.count}` : "";
        }
      }).catch(() => {}).finally(() =>
        setAnalysis({ kind, active, detail, elapsed: Math.round((now() - started) / 1000) }));
    }, 1000);
    return () => { clearInterval(timer); setAnalysis(undefined); };
  }
  const [decisions, decide] = useState<Record<string, string>>({});
  const [coordinate, setCoordinate] = useState("");
  const [choice, choose] = useState("");
  const rubric = useRef<{practice_id?: string; version?: string}>({});
  const epoch = useRef(0);
  const sequence = useRef(0);

  function reset(id = "") {
    epoch.current++; setCoordinate(""); rubric.current = {}; choose(""); select(id); practice(""); type(""); say("");
  }
  async function run(action: () => Promise<void>) {
    setBusy(true); say("");
    try { await action(); }
    catch (error) {
      const detail = isAxiosError(error) && error.response?.data?.detail;
      say(typeof detail === "string" ? detail : "Could not reach the lesson service. Check your connection and sign-in.");
    } finally { setBusy(false); }
  }
  async function refresh() {
    list((await api.get("/lessons", { baseURL })).data);
  }
  useEffect(() => {
    const controller = new AbortController();
    api.get<Entry[]>("/lessons", { baseURL, signal: controller.signal })
      .then(res => list(res.data))
      .catch(() => { if (!controller.signal.aborted) say("Could not load lessons."); });
    return () => controller.abort();
  }, []);
  async function open(id: string, position = 0) {
    const request = ++sequence.current;
    reset(); time(position);
    if (position < 0) return;
    const res = await api.get<Lesson>("/lessons/"+id, { baseURL, params: { ms: position } });
    if (request === sequence.current) {
      show(res.data); decide({}); cursor.current = 0; setViewPage(1); setScript(undefined); setHistory([]);
      setHeard(new Set()); setExplanations({}); explainCache.current = {}; setSummary(""); setFollow(false);
      if (res.data.pages && res.data.approved) {
        // Gemini rewrites the page for listening; until it arrives (or if it fails) the blocks are read as extracted.
        api.get<Script>("/lessons/"+id+"/script", { baseURL, timeout: 300000 })
          .then(r => { if (request === sequence.current) setScript(r.data); })
          .catch(() => { if (request === sequence.current) setScript({ blocks: {}, failed: true }); });
      }
    }
  }
  const flat = useMemo(() => lesson?.pages?.flatMap(p => p.blocks.map(b => ({...b, page: p.page}))) ?? [], [lesson]);

  function stopReading() {
    readToken.current++;
    explainToken.current++;
    setExplaining(undefined);
    speechSynthesis.cancel();
    setReading(false);
  }
  /** S: read the worksheet aloud from the current block, following it on the page view. */
  async function startReading() {
    const token = ++readToken.current;
    speechSynthesis.cancel();
    setReading(true);
    for (let i = Math.min(cursor.current, flat.length - 1); i >= 0 && i < flat.length; i++) {
      if (token !== readToken.current) return;
      const b = flat[i];
      cursor.current = i;
      reset(b.id);
      setViewPage(b.page);
      document.getElementById("block-"+b.id)?.scrollIntoView({ behavior: "smooth", block: "center" });
      const line = spoken(b, script);
      if (!line.text.trim()) continue;  // e.g. an axis tick, already covered by its figure
      setSpeakingId(b.id);
      markHeard(b.id);
      await speak(line.text);
      setSpeakingId(current => current === b.id ? "" : current);
      if (token !== readToken.current) return;
      if (line.extracted) await ting();
    }
    if (token !== readToken.current) return;
    cursor.current = 0;
    setReading(false);
    await speak("End of the worksheet.");
    await ting();
  }
  /**
   * M starts listening (rising notes). Hold M while speaking and release it, or tap M, speak, and tap M again.
   * Then the question is sent, a quiet tick plays while waiting, and the spoken answer ends with a ting.
   */
  async function startVoice() {
    if (!lesson?.approved || voice.current) return;
    stopReading();
    if (lesson.video_id) return startVideoVoice(lesson);
    const target = item || flat[cursor.current]?.id || lesson.moments?.at(-1)?.id;
    if (!target) { await speak("Select a part of the lesson first, or press S to start reading."); return ting(); }
    voice.current = { ...listen(), target, since: now() };
    setListening(true);
    say("Listening… release M, or press M again, when you have finished.");
    listeningTone();
  }
  /**
   * YouTube: M pauses the video where it is, picks the description on screen at that moment, and listens.
   * After the spoken answer and the ting, the video carries on if it was playing.
   */
  /** The description on screen at a position: the latest one revealed up to then (the learner view hides later ones). */
  // The pipeline anchors a question to the selected description's own time window. When an earlier
  // description is selected after playback moved on, send a time inside that window, not the pause position.
  function focusMs() {
    const times = (lesson?.moments ?? []).map(m => ({id: m.id, at: m.observed_ms ?? 0}));
    const at = times.find(m => m.id === item)?.at;
    if (at === undefined) return ms;
    const later = times.map(m => m.at).filter(t => t > at);
    return later.length ? Math.max(at, Math.min(ms, Math.min(...later) - 1)) : Math.max(at, ms);
  }

  async function momentAt(current: Lesson, position: number) {
    const res = await api.get<Lesson>("/lessons/"+current.lesson_id, { baseURL, params: { ms: position } });
    const visible = (res.data.moments ?? []).filter(m => (m.observed_ms ?? 0) <= position);
    show(res.data); time(position);
    return visible.reduce<Block | undefined>((best, m) => !best || (m.observed_ms ?? 0) >= (best.observed_ms ?? 0) ? m : best, undefined);
  }
  /** Ask the tutor; the answer is shown, kept in the history, read aloud, and ends with a ting. */
  async function askAloud(question: string, target: string, at: number) {
    if (!lesson) return;
    type(question);
    const ticker = setInterval(workingTick, 2500);
    setBusy(true);
    let reply: string;
    try {
      const {data} = await api.post<Answer>("/lessons/"+lesson.lesson_id+"/tutor", {
        item: target, ms: at, epoch: epoch.current, question, cursor_x: coordinate ? Number(coordinate) : undefined,
      }, { baseURL, timeout: 90000 });
      say(answerText(data));
      setHistory(prev => [...prev, { id: now(), question, answer: answerText(data) }]);
      reply = answerText(data, true);
    } catch (error) {
      const detail = isAxiosError(error) && error.response?.data?.detail;
      reply = typeof detail === "string" ? detail : "The lesson service could not answer. Check your connection.";
      say(reply);
    } finally { clearInterval(ticker); setBusy(false); }
    await speak(reply);
    await ting();
  }
  /** A quick question (buttons or keys 1 to 8) about what is on screen now, or the current worksheet block. */
  async function askPreset(question: string) {
    if (!lesson?.approved || busy || voice.current) return;
    stopReading();
    setTab("ask");
    if (lesson.video_id) {
      const video = player.current;
      const resume = video?.busy() ?? false;
      video?.quiet(true);
      video?.pause();
      const position = Math.floor(video?.time() ?? ms);
      const latest = await momentAt(lesson, position).catch(() => undefined);
      if (latest) { reset(latest.id); await askAloud(question, latest.id, position); }
      else { await speak("Nothing has been described yet at this point in the video."); await ting(); }
      video?.quiet(false);
      if (resume) video?.play();
      return;
    }
    const target = item || flat[cursor.current]?.id;
    if (!target) { await speak("Choose a block in the worksheet first, or press S to start reading."); return ting(); }
    await askAloud(question, target, 0);
  }
  async function startVideoVoice(current: Lesson) {
    const video = player.current;
    const resume = video?.busy() ?? false;
    video?.quiet(true);
    video?.pause();
    const position = Math.floor(video?.time() ?? ms);
    // Hold the key down from here: listening starts now; the moment is looked up while the learner speaks.
    const session = { ...listen(), target: "", since: now(), ms: position, resume };
    voice.current = session;
    setListening(true);
    say("Listening… release M, or press M again, when you have finished.");
    listeningTone();
    try {
      const latest = await momentAt(current, position);
      if (latest) { reset(latest.id); session.target = latest.id; }
    } catch { /* the question is still asked; finishVoice reports a missing moment */ }
  }
  async function finishVoice() {
    const session = voice.current;
    if (!session || !lesson) return;
    voice.current = undefined;
    setListening(false);
    session.stop();
    stoppedTone();
    const target = session.target;
    let question = "";
    let failure = "";
    try { question = (await session.result).trim(); }
    catch (error) {
      failure = error instanceof Error && error.message === "microphone"
        ? "I could not use the microphone. Allow microphone access for this site in the browser, then try again."
        : "I could not turn your speech into text. Check that the lesson service is running, or type your question.";
    }
    const carryOn = () => { player.current?.quiet(false); if (session.resume) player.current?.play(); };
    if (!question || !target) {
      const text = failure || (!question
        ? "I did not hear a question. Hold M and speak a little closer to the microphone, or type in the question box."
        : "Nothing has been described yet at this point in the video. Let it play a little further, then ask again.");
      say(text); await speak(text); await ting(); return carryOn();
    }
    await askAloud(question, target, session.ms ?? focusMs());
    carryOn();
  }
  function toggleVoice() { if (voice.current) void finishVoice(); else void startVoice(); }

  /** Explain one PDF page aloud (Gemini, from the page's blocks and the knowledge graph; cached on the server). */
  async function explainPage(page: number, token: number, mode: "page" | "auto" | "follow") {
    if (!lesson) return false;
    setExplaining({ mode, page, thinking: true });
    let text = explainCache.current[page];
    if (!text) {
      try {
        const { data } = await api.get<{ text: string }>(`/lessons/${lesson.lesson_id}/explain/${page}`, { baseURL, timeout: 180000 });
        text = data.text || "There is nothing on this page to explain.";
      } catch { text = "I could not explain this page. Check that the lesson service is running."; }
      explainCache.current[page] = text;
      setExplanations(prev => ({ ...prev, [page]: text }));
    }
    if (token !== explainToken.current) return false;
    setExplaining({ mode, page, thinking: false });
    await speak(`Page ${page}. ${text}`);
    if (token !== explainToken.current) return false;
    await ting();
    return true;
  }
  function explainOne(page: number) {
    stopReading(); setFollow(false);
    const token = ++explainToken.current;
    void explainPage(page, token, "page").then(() => { if (token === explainToken.current) setExplaining(undefined); });
  }
  /** Explain page by page from the page in view, scrolling along. */
  async function explainFromHere() {
    stopReading(); setFollow(false);
    const token = ++explainToken.current;
    for (let page = viewPage; page <= pageCount; page++) {
      goTo(page);
      if (!await explainPage(page, token, "auto")) return;
    }
    if (token !== explainToken.current) return;
    setExplaining(undefined);
    await speak("End of the document.");
    await ting();
  }
  async function summariseDocument() {
    if (!lesson) return;
    stopReading(); setFollow(false);
    const token = ++explainToken.current;
    setSummarising(true);
    let text = summary;
    if (!text) {
      try { text = (await api.get<{ text: string }>(`/lessons/${lesson.lesson_id}/summary`, { baseURL, timeout: 300000 })).data.text; }
      catch { text = "I could not summarise the document. Check that the lesson service is running."; }
      setSummary(text);
    }
    setSummarising(false);
    if (token !== explainToken.current) return;
    await speak("Summary. " + text);
    if (token === explainToken.current) await ting();
  }

  // Full explanation (video): while playing, pause at each newly revealed description, read it, then carry on.
  useEffect(() => {
    if (!lesson?.video_id || !lesson.approved || !settings.auto || settings.verbosity !== "full") return;
    const id = lesson.lesson_id;
    let spokenUpTo = -1;
    let working = false;
    const timer = setInterval(async () => {
      const video = player.current;
      if (!video || working || voice.current || !video.busy()) return;
      const position = Math.floor(video.time());
      if (spokenUpTo < 0 || position < spokenUpTo - 2000) { spokenUpTo = position; return; }  // start or seek back
      working = true;
      try {
        const res = await api.get<Lesson>("/lessons/"+id, { baseURL, params: { ms: position } });
        const fresh = (res.data.moments ?? []).filter(m => (m.observed_ms ?? 0) > spokenUpTo && (m.observed_ms ?? 0) <= position);
        spokenUpTo = position;
        if (fresh.length) {
          video.quiet(true);
          video.pause();
          show(res.data); time(position);
          for (const moment of fresh) {
            setSpeakingId(moment.id);
            setHeard(prev => new Set(prev).add(moment.id));
            await speak(moment.description || moment.text || "");
          }
          setSpeakingId("");
          await ting();
          video.quiet(false);
          video.play();
        }
      } catch { /* try again on the next tick */ } finally { working = false; }
    }, 1500);
    return () => clearInterval(timer);
  }, [lesson?.lesson_id, lesson?.video_id, lesson?.approved, settings.auto, settings.verbosity]);

  // Explain as I scroll (PDF): the page that stays at the top of the worksheet view for a moment is explained.
  useEffect(() => {
    const root = worksheetRef.current;
    if (!follow || !root) return;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const observer = new IntersectionObserver(entries => {
      const top = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      const page = Number(top?.target.getAttribute("data-page"));
      if (!page || page === last) return;
      clearTimeout(settle);
      settle = setTimeout(() => {
        last = page;
        setViewPage(page);
        const token = ++explainToken.current;
        speechSynthesis.cancel();
        void explainPage(page, token, "follow");
      }, 1200);
    }, { root, rootMargin: "-10% 0px -70% 0px", threshold: 0 });
    root.querySelectorAll("section[data-page]").forEach(section => observer.observe(section));
    return () => { observer.disconnect(); clearTimeout(settle); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- explainPage reads refs; re-subscribing per render would re-explain
  }, [follow, lesson?.lesson_id]);
  useEffect(() => {
    keys.current = e => {
      if (!lesson?.approved || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable='true']")) return;
      const key = e.key.toLowerCase();
      if (key === "s" && lesson.pages) { e.preventDefault(); if (reading) stopReading(); else void startReading(); }
      else if (key === "s" && lesson.video_id) { e.preventDefault(); if (!voice.current) player.current?.toggle(); }
      else if (key === "m") { e.preventDefault(); toggleVoice(); }
      else if (/^[1-8]$/.test(key)) { e.preventDefault(); void askPreset(PRESETS[lesson.video_id ? "video" : "pdf"][Number(key) - 1]); }
      else if (key === "escape") { stopReading(); setFollow(false); }
    };
    // Holding M for more than half a second is push-to-talk: releasing it ends the question.
    keysUp.current = e => {
      if (e.key.toLowerCase() === "m" && voice.current && now() - voice.current.since > 500) void finishVoice();
    };
  });
  useEffect(() => {
    const handle = (e: KeyboardEvent) => keys.current(e);
    const release = (e: KeyboardEvent) => keysUp.current(e);
    const reader = readToken;
    const mic = voice;
    window.addEventListener("keydown", handle);
    window.addEventListener("keyup", release);
    return () => {
      window.removeEventListener("keydown", handle); window.removeEventListener("keyup", release);
      reader.current++; mic.current?.stop(); speechSynthesis.cancel();
    };
  }, []);
  /** Dictate: record, then put the words in the question box for the learner to check and send. */
  async function dictate() {
    if (dictation.current) { dictation.current.stop(); return; }
    const session = listen();
    dictation.current = session;
    setDictating(true);
    listeningTone();
    say("Listening… press Dictate again when you have finished.");
    try {
      const text = (await session.result).trim();
      if (text) { type(text); say("Check the words in the question box, then press Ask."); }
      else say("I did not hear anything. Try again a little closer to the microphone.");
    } catch (error) {
      say(error instanceof Error && error.message === "microphone"
        ? "Allow microphone access for this site in the browser, then try again."
        : "I could not turn your speech into text. Check that the lesson service is running.");
    } finally { dictation.current = undefined; setDictating(false); stoppedTone(); }
  }
  function submit(mode: "ask" | "practice" | "check") {
    void run(async () => {
      const request = sequence.current;
      const {data} = await api.post("/lessons/"+lesson?.lesson_id+"/tutor", {
        item, ms: focusMs(), epoch: epoch.current, cursor_x: coordinate ? Number(coordinate) : undefined, choice: choice || undefined, ...rubric.current, question: mode === "ask" ? input : undefined,
        answer: mode === "check" ? input : undefined,
      }, { baseURL, timeout: 90000 });
      if (request !== sequence.current) return;
      if (mode === "practice") { rubric.current = {practice_id: data.item_id, version: data.version}; practice(data.prompt); type(""); return; }
      if (mode === "check") return say(data.correct ? "Correct!" : data.hint);
      say(answerText(data));
      setHistory(prev => [...prev, { id: now(), question: input, answer: answerText(data) }]);
      type("");
    });
  }
  const KIND_ICON: Record<string, typeof FileText> = { figure: ImageIcon, image: ImageIcon, equation: Sigma, table: Table };
  /** A block row after Aster's reader: page and kind on the left, the content, and a read-aloud link. */
  function block(b: Block & { page?: number }) {
    const text = b.description || b.text || b.id;
    const extracted = !((b.kind === "text" || b.kind === "heading") && !!b.text);
    const Icon = KIND_ICON[b.kind ?? ""] ?? FileText;
    const selected = item === b.id;
    const talking = speakingId === b.id;
    return <li key={b.id} id={"block-"+b.id} className={cn("group flex gap-4 px-5 py-4 transition-colors duration-300",
      talking ? "bg-primary/10" : selected ? "bg-muted" : "hover:bg-muted/50")}>
      <div className="flex w-12 shrink-0 flex-col items-center gap-2">
        <span className="font-mono text-[11px] text-muted-foreground">
          {b.observed_ms !== undefined ? `${Math.round(b.observed_ms/1000)}s` : b.page ? `p${b.page}` : ""}</span>
        {extracted && <span className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-foreground"><Icon className="h-4 w-4" /></span>}
      </div>
      <div className="min-w-0 flex-1">
        {b.observed_ms !== undefined ? <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
          {b.category && <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{b.category}</span>}
          {b.schedule?.policy === "pause_video" && <span className="text-muted-foreground">pauses video</span>}
          {heard.has(b.id) && <span className="ml-auto inline-flex items-center gap-1 text-muted-foreground"><Check className="h-3 w-3" />heard</span>}
        </div> : extracted && b.kind && <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-foreground px-2 py-0.5 text-background">{b.kind}</span>
          <span className="text-muted-foreground">described for you</span>
          {heard.has(b.id) && <span className="ml-auto inline-flex items-center gap-1 text-muted-foreground"><Check className="h-3 w-3" />heard</span>}
        </div>}
        <button aria-pressed={selected} disabled={busy} onClick={() => {
          reset(b.id);
          const at = flat.findIndex(f => f.id === b.id);
          if (at >= 0) { cursor.current = at; setViewPage(flat[at].page); }
        }} className={cn("w-full rounded-lg text-left whitespace-pre-wrap",
          b.kind === "heading" ? "font-display text-lg font-semibold tracking-tight" : "text-sm leading-relaxed",
          extracted ? "text-foreground" : "text-muted-foreground", selected && "text-foreground")}>
          {text}
        </button>
        <div className="mt-2 flex flex-wrap gap-4">
          <button onClick={async () => {
            speechSynthesis.cancel(); setSpeakingId(b.id); markHeard(b.id);
            await speak(spoken(b, script).text || text);
            setSpeakingId(current => current === b.id ? "" : current);
          }} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
            {talking ? <><Waveform bars={4} className="h-3 text-primary" /><span className="text-foreground">reading…</span></>
              : <><Volume2 className="h-3.5 w-3.5" />{b.observed_ms !== undefined ? "Replay" : "Read this aloud"}</>}
          </button>
          {b.observed_ms !== undefined && <button onClick={() => player.current?.seek(b.observed_ms ?? 0)}
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
            <Play className="h-3.5 w-3.5" />Play from here</button>}
        </div>
      </div>
    </li>;
  }

  const pageCount = lesson?.pages?.length ?? 0;
  const title = entries.find(e => e.id === lesson?.lesson_id)?.title ?? (lesson?.pages ? "Worksheet" : "YouTube lesson");
  const status = listening ? { state: "listening" as const, label: "Listening…" }
    : busy ? { state: "thinking" as const, label: "Thinking…" }
    : summarising ? { state: "thinking" as const, label: "Summarising…" }
    : explaining?.thinking ? { state: "thinking" as const, label: `Reading page ${explaining.page}…` }
    : explaining ? { state: "speaking" as const, label: `Explaining page ${explaining.page}` }
    : reading ? { state: "speaking" as const, label: `Reading page ${viewPage}` } : undefined;
  const goTo = (page: number) => {
    const next = Math.min(Math.max(page, 1), pageCount);
    setViewPage(next);
    document.getElementById("page-"+next)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const selectedText = (() => {
    const found = flat.find(b => b.id === item) ?? lesson?.moments?.find(m => m.id === item);
    return found ? (found.description || found.text || "") : "";
  })();

  return <div className="mx-auto max-w-[1500px] space-y-5 p-1">
    <Panel aria-label="Lessons">
      <header className="flex flex-wrap items-center gap-3 px-5 py-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted"><FileText className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-lg font-semibold tracking-tight">Worksheet &amp; YouTube lessons</h1>
          <p className="text-sm text-muted-foreground">Upload a PDF worksheet or paste a YouTube link. The lesson opens as soon as the analysis finishes.</p>
        </div>
      </header>
      <form className="flex flex-wrap items-end gap-3 border-t border-border px-5 py-4" onSubmit={e => {
        e.preventDefault();
        const body = new FormData(e.currentTarget);
        if (!(body.get("file") as File).size) body.delete("file");
        const job = crypto.randomUUID();
        body.append("job", job);
        void run(async () => {
          show(undefined);
          const stop = watchAnalysis(job, body.has("file") ? "pdf" : "video");
          let res;
          try { res = await api.post("/lessons", body, {baseURL, timeout: 600000, headers: {"Content-Type": undefined}}); }
          finally { stop(); }
          await refresh();
          show(undefined);
          await open(res.data.id);
          void ting();
        });
      }}>
        <label className="min-w-56 flex-1 space-y-1 text-xs text-muted-foreground">Worksheet PDF · up to 20 MiB and 20 pages
          <Input name="file" type="file" accept="application/pdf" className="rounded-full" /></label>
        <label className="min-w-56 flex-1 space-y-1 text-xs text-muted-foreground">Or paste a YouTube link
          <Input name="url" type="url" placeholder="https://youtu.be/…" defaultValue={prefillUrl} key={prefillUrl} className="rounded-full" /></label>
        <PillButton solid disabled={busy}>{busy && !lesson ? "Analysing…" : "Submit lesson"}</PillButton>
      </form>
      {entries.length > 0 && <div className="border-t border-border px-5 py-4">
        <div className="mb-2 flex items-center gap-3">
          <MicroLabel>Your lessons</MicroLabel><span className="h-px flex-1 bg-border" />
          <button className="text-xs text-muted-foreground hover:text-foreground" disabled={busy} onClick={() => void run(refresh)}>Refresh</button>
        </div>
        <ul className="flex flex-wrap gap-2">
          {entries.map(e => <li key={e.id}><button disabled={busy} aria-current={lesson?.lesson_id === e.id}
            onClick={() => void run(async () => { show(undefined); await open(e.id); })}
            className={cn("rounded-full border px-3 py-1.5 text-xs transition-colors",
              lesson?.lesson_id === e.id ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground/40")}>
            {e.title}{e.approved ? "" : " · awaiting review"}</button></li>)}
        </ul>
      </div>}
    </Panel>

    {analysis && <AnalysisProgress title={analysis.kind === "pdf" ? "Analysing the worksheet" : "Analysing the video"}
      steps={ANALYSIS_STEPS[analysis.kind].map(step => step.label)} active={analysis.active} detail={analysis.detail} elapsed={analysis.elapsed} />}

    {lesson && <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0 space-y-4">
        <Panel aria-label={lesson.pages ? "Reading controls" : "Video"}>
          <header className="flex flex-wrap items-center gap-3 px-5 py-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted">
              {lesson.pages ? <FileText className="h-5 w-5" /> : <VideoIcon className="h-5 w-5" />}</span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-display text-lg font-semibold tracking-tight">{title}</h2>
              <p className="text-sm text-muted-foreground">{lesson.mode === "live" ? "Live analysis" : "Prepared demo"}
                {lesson.pages && <> · {pageCount} {pageCount === 1 ? "page" : "pages"} · page <span className="text-foreground">{viewPage}</span></>}
                {lesson.moments && <> · {lesson.moments.length} descriptions so far</>}</p>
            </div>
            {status && <StatusPill state={status.state} label={status.label} />}
          </header>

          {lesson.pages && lesson.approved && <>
            <div className="flex flex-wrap gap-2 border-t border-border px-5 py-4">
              <PillButton solid disabled={summarising} onClick={() => void summariseDocument()}>
                <Sparkles className="h-4 w-4" />{summarising ? "Summarising…" : "Summarise the whole document"}</PillButton>
              <PillButton active={explaining?.mode === "auto"} aria-pressed={explaining?.mode === "auto"}
                onClick={() => explaining?.mode === "auto" ? stopReading() : void explainFromHere()}>
                {explaining?.mode === "auto" ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {explaining?.mode === "auto" ? "Stop explaining" : "Explain page by page"}</PillButton>
              <PillButton active={follow} aria-pressed={follow} onClick={() => { if (follow) { setFollow(false); stopReading(); } else { stopReading(); setFollow(true); } }}>
                <Eye className="h-4 w-4" />{follow ? "Stop following" : "Explain as I scroll"}</PillButton>
              <PillButton active={reading} aria-pressed={reading} onClick={() => reading ? stopReading() : void startReading()}>
                {reading ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{reading ? "Stop reading" : "Read aloud"}</PillButton>
              <PillButton active={listening} aria-pressed={listening} disabled={busy && !listening} onClick={toggleVoice}>
                {listening ? <Waveform bars={4} className="h-3" /> : <Mic className="h-4 w-4" />}
                {listening ? "Finished speaking" : "Ask by voice"}</PillButton>
              <PillButton aria-label="Previous page" disabled={viewPage <= 1} onClick={() => goTo(viewPage - 1)}><ChevronLeft className="h-4 w-4" /></PillButton>
              <PillButton aria-label="Next page" disabled={viewPage >= pageCount} onClick={() => goTo(viewPage + 1)}><ChevronRight className="h-4 w-4" /></PillButton>
            </div>
            <p className="border-t border-border px-5 py-2 text-xs text-muted-foreground">
              <Key>S</Key> read aloud / stop · <Key>M</Key> hold to ask, or press, speak and press again · <Key>1</Key>–<Key>8</Key> quick
              questions · <Key>Esc</Key> stop ·
              a ting marks the end of each described equation or diagram, each answer and the worksheet ·{" "}
              {!script ? "preparing the spoken version…" : script.failed ? "spoken version unavailable, reading the page as extracted" : "worded for listening"}</p>
            {summary && <div className="border-t border-border px-5 py-4">
              <MicroLabel className="flex items-center gap-2 text-primary"><Sparkles className="h-3.5 w-3.5" />Summary</MicroLabel>
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{summary}</p>
            </div>}
          </>}

          {lesson.video_id && <div className="space-y-3 border-t border-border px-5 py-4">
            <div className="overflow-hidden rounded-xl border border-border">
              <Video id={lesson.video_id} cues={lesson.gap_cues ?? []} narrate={narrate} handleRef={player}
                pause={position => void run(() => open(lesson.lesson_id, position))}/>
            </div>
            {lesson.approved && <div className="flex flex-wrap gap-2">
              <PillButton onClick={() => player.current?.toggle()}><Play className="h-4 w-4" />Play / pause</PillButton>
              <PillButton active={listening} aria-pressed={listening} disabled={busy && !listening} onClick={toggleVoice}>
                {listening ? <Waveform bars={4} className="h-3" /> : <Mic className="h-4 w-4" />}
                {listening ? "Finished speaking" : "Ask about this moment"}</PillButton>
            </div>}
            <p className="text-xs text-muted-foreground"><Key>S</Key> play or pause · <Key>M</Key> hold to ask about what is on screen now, or
              press, speak and press again. The video pauses, the answer is spoken, a ting marks the end, and the video carries on.</p>
            <p className="text-xs text-muted-foreground"><Key>1</Key>–<Key>8</Key> quick questions about the screen. {settings.verbosity === "full"
              ? "Full explanation: the video pauses at every description while it is read."
              : lesson.gap_cues?.length ? `Adaptive: descriptions in the speaker's ${lesson.gap_cues.length} natural ${lesson.gap_cues.length === 1 ? "pause" : "pauses"}; short ones stop the video.`
              : "No natural-pause narration in this lesson; submit the link again to analyse the pauses, or choose Full explanation."}
              {!settings.auto && " Automatic descriptions are off (Speech and display)."}</p>
          </div>}

          {(listening || busy) && <div aria-live="assertive" className="flex items-center gap-3 border-t border-border px-5 py-3 text-sm">
            {listening ? <><Waveform bars={5} className="h-4 shrink-0 text-primary" />
              <span className="text-muted-foreground">Listening. Speak now, then let go of <Key>M</Key> or press it again.</span></>
              : <><SkeletonLines widths={[40]} /><span className="text-muted-foreground">Working…</span></>}
          </div>}

          {(lesson.warnings?.length || lesson.notice) && <div className="space-y-1 border-t border-border px-5 py-3 text-xs text-muted-foreground">
            {lesson.warnings?.map((warning, i) => <p key={i}>{warning}</p>)}
            {lesson.notice && <p>{lesson.notice}</p>}
          </div>}
        </Panel>

        {lesson.pages && <Panel ref={worksheetRef} aria-label="Worksheet" className="max-h-[75vh] overflow-y-auto">
          {lesson.pages.map(p => { const active = (reading && viewPage === p.page) || explaining?.page === p.page;
            return <section key={p.page} id={"page-"+p.page} data-page={p.page} aria-label={`Page ${p.page}`}
            className={cn("border-b border-border px-0 py-5 transition-colors duration-500 last:border-b-0",
              active && "bg-primary/[0.04] ring-1 ring-inset ring-primary/30")}>
            <div className="flex items-center gap-3 px-5">
              <span className="font-mono text-[11px] text-muted-foreground">page {p.page}</span>
              {active && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] text-primary">
                {explaining?.page === p.page ? (explaining.thinking ? "reading…" : "explaining") : "reading"}</span>}
              <span className="h-px flex-1 bg-border" />
              <button onClick={() => explainOne(p.page)} disabled={explaining?.page === p.page && explaining.thinking}
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50">
                <Volume2 className="h-3.5 w-3.5" />{explaining?.page === p.page && explaining.thinking ? "Thinking…" : "Explain this page"}</button>
            </div>
            {Math.abs(p.page - viewPage) <= 1 || follow
              ? <div className="mt-3 px-5"><PageImage id={lesson.lesson_id} page={p.page} /></div>
              : <button className="mx-5 mt-3 rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground" onClick={() => goTo(p.page)}>Show page {p.page}</button>}
            {explaining?.page === p.page && explaining.thinking && !explanations[p.page] && <div className="mx-5 mt-4 rounded-xl border border-border bg-background/40 p-4">
              <MicroLabel className="flex items-center gap-2"><Sparkles className="h-3.5 w-3.5" />Reading page {p.page}…</MicroLabel>
              <div className="mt-3"><SkeletonLines /></div>
            </div>}
            {explanations[p.page] && <div className="mx-5 mt-4 rounded-xl border border-primary/40 bg-background/60 p-4">
              <MicroLabel className="flex items-center gap-2 text-primary"><Sparkles className="h-3.5 w-3.5" />DrishtiAI explains page {p.page}</MicroLabel>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{explanations[p.page]}</p>
            </div>}
            <ul className="mt-3 divide-y divide-border">{p.blocks.map(b => block({ ...b, page: p.page }))}</ul>
          </section>; })}
          <details className="border-t border-border px-5 py-3 text-xs text-muted-foreground"><summary>Original PDF file</summary>
            <Worksheet key={lesson.lesson_id} id={lesson.lesson_id} /></details>
        </Panel>}

        {lesson.video_id && <Panel aria-label="Audio descriptions">
          <header className="flex items-center gap-3 px-5 py-3">
            <h2 className="font-display text-base font-semibold tracking-tight">Audio descriptions <span className="text-sm font-normal text-muted-foreground">({lesson.moments?.length ?? 0})</span></h2>
            <span className="ml-auto text-xs text-muted-foreground">up to {Math.round(ms/1000)}s · {lesson.moments?.filter(m => heard.has(m.id)).length ?? 0} heard so far</span>
          </header>
          <ul className="divide-y divide-border border-t border-border">
            {lesson.moments?.filter(m => reviewer && !lesson.approved || (m.observed_ms ?? 0) <= ms).map(m => block(m))}
          </ul>
        </Panel>}

        {lesson.pending && lesson.pending.length > 0 && <Panel aria-label="Teacher review" className="space-y-3 p-5">
          <h2 className="font-display text-lg font-semibold tracking-tight">Review before publishing</h2>
          {lesson.pending.map(({key, candidate, page}) => <fieldset className="rounded-xl border border-border p-4" key={key}>
            <legend className="px-1 text-xs text-muted-foreground">{page ? "Page "+page : "Video observation"}</legend>
            <dl className="text-sm">{Object.entries(candidate).filter(([,v]) => v != null && String(v).length > 0).map(([field,value]) =>
              <div key={field} className="my-2 break-words"><dt className="text-xs text-muted-foreground">{field.replaceAll("_"," ")}</dt>
                <dd>{typeof value === "object" ? JSON.stringify(value) : String(value)}</dd></div>)}</dl>
            {["Accept","Reject"].map(action => <label className="mr-5 text-sm" key={action}>
              <input type="radio" name={key} checked={decisions[key] === action} onChange={() => decide(prev => ({...prev,[key]:action}))}/> {action}
            </label>)}
          </fieldset>)}
        </Panel>}
        {!lesson.approved && reviewer && <PillButton solid disabled={busy || lesson.pending?.some(p => !decisions[p.key])} onClick={() => void run(async () => {
          await api.post("/lessons/"+lesson.lesson_id+"/approve", {
            reviewed: Object.keys(decisions), rejected: Object.keys(decisions).filter(k => decisions[k] === "Reject"),
          }, {baseURL, timeout: 600000});
          await refresh(); await open(lesson.lesson_id);
        })}><Check className="h-4 w-4" />I reviewed this lesson · Approve</PillButton>}
      </div>

      {lesson.approved && <aside className="space-y-5 xl:sticky xl:top-20 xl:self-start">
        <SpeechPanel video={!!lesson.video_id} />
        <Segmented id="lesson-tab" label="Lesson assistant" value={tab}
          onChange={next => { setTab(next); if (next === "ask" && prompt) reset(item); }}
          options={[{ id: "ask", label: "Ask", icon: MessageCircle }, { id: "practice", label: "Practice", icon: Target }]} />
        <Panel className="space-y-4 p-5" aria-label={tab === "ask" ? "Ask about this lesson" : "Practice"}>
          {tab === "ask" && <div className="space-y-2">
            <h2 className="flex items-center gap-2 font-display text-base font-semibold tracking-tight">
              <MessageCircle className="h-4 w-4 text-primary" />{lesson.video_id ? "Ask about the screen" : "Ask about the page"}</h2>
            <p className="text-xs text-muted-foreground">{lesson.video_id ? "I pause the lesson, look at what is on screen, answer, then carry on."
              : "I answer about the block you chose, or the one being read."}</p>
            <PresetQuestions presets={PRESETS[lesson.video_id ? "video" : "pdf"]} disabled={busy} onAsk={q => void askPreset(q)} />
          </div>}
          <div>
            <MicroLabel>{item ? "Selected" : "Nothing selected"}</MicroLabel>
            <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{item ? selectedText
              : lesson.pages ? "Choose a block in the worksheet, or press S to start reading." : "Pause the video and choose a description."}</p>
          </div>
          {item && tab === "ask" && <>
            {lesson.mode === "live" && lesson.pages && <Input type="number" step="any" aria-label="Graph x coordinate" placeholder="Optional graph x coordinate"
              className="rounded-full" value={coordinate} onChange={e => { epoch.current++; setCoordinate(e.target.value); }}/>}
            <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (input.trim()) submit("ask"); }}>
              <Input aria-label="Question" placeholder="Ask anything… e.g. where is the minimum?" value={input}
                onChange={e => type(e.target.value)} className="min-w-0 flex-1 rounded-full" />
              <PillButton solid disabled={busy || !input.trim()}>Ask</PillButton>
            </form>
            <div className="flex flex-wrap gap-2">
              <PillButton type="button" active={dictating} aria-pressed={dictating} onClick={() => void dictate()}>
                {dictating ? <Waveform bars={4} className="h-3" /> : <Mic className="h-4 w-4" />}{dictating ? "Stop dictation" : "Dictate"}</PillButton>
              {<PillButton type="button" active={listening} onClick={toggleVoice}>
                {listening ? <Waveform bars={4} className="h-3" /> : <Volume2 className="h-4 w-4" />}{listening ? "Finished speaking" : "Ask and hear the answer"}</PillButton>}
            </div>
          </>}
          {item && tab === "practice" && <>
            {!prompt && lesson.mode === "live" && <Input placeholder="Optional practice focus, e.g. dashed curve" aria-label="Practice focus"
              className="rounded-full" value={choice} onChange={e => choose(e.target.value)}/>}
            {prompt ? <>
              <div className="rounded-xl border border-border bg-background/60 p-4 text-sm">{prompt}</div>
              <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (input.trim()) submit("check"); }}>
                <Input aria-label="Practice answer" placeholder="Your answer" value={input} onChange={e => type(e.target.value)} className="min-w-0 flex-1 rounded-full" />
                <PillButton solid disabled={busy || !input.trim()}>Check</PillButton>
              </form>
              <PillButton type="button" onClick={() => reset(item)}>New question</PillButton>
            </> : <PillButton solid type="button" disabled={busy} onClick={() => submit("practice")}><Target className="h-4 w-4" />Make a practice question</PillButton>}
          </>}
          <p role="status" className="text-sm text-muted-foreground empty:hidden">{busy ? "Working…" : message}</p>
          {tab === "ask" && history.length > 0 && <ul className="space-y-3">
            {[...history].reverse().slice(0, 5).map(entry => <li key={entry.id} className="rounded-xl border border-border bg-background/60 p-4">
              <p className="text-sm font-medium">{entry.question}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{entry.answer}</p>
            </li>)}
          </ul>}
        </Panel>
      </aside>}
    </div>}

    {!lesson && !analysis && <p role="status" className="text-sm text-muted-foreground empty:hidden">{busy ? "Working…" : message}</p>}
  </div>;
}
