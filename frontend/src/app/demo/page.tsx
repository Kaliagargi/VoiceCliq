"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronRight, ExternalLink, FileVideo, Headphones, Play, RotateCcw, Search, Sparkles, Volume2 } from "lucide-react";
import { BrandLogo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge, Button, Card, Input } from "@/components/ui";
import { YouTubeLessonPlayer, type VideoHandle } from "@/components/learn/youtube-lesson-player";
import { applyVoice } from "@/lib/voice-settings";
import { cn } from "@/lib/utils";
import lesson from "./cached-lesson.json";

const workflow = [
  { title: "Import YouTube link", detail: "Source identified and metadata resolved." },
  { title: "Analyze visual content", detail: `${lesson.moments.length} timestamped visual observations.` },
  { title: "Prepare narration", detail: `${lesson.gapCues.length} estimated gaps for audio descriptions.` },
  { title: "Open accessible lesson", detail: "Cached analysis is ready to explore." },
];

const questions = ["What is a payoff matrix?", "What determines the final outcome?", "What is a dominant strategy?"];
const stopWords = new Set(["a", "an", "the", "is", "are", "does", "do", "what", "how", "of", "in", "to", "and", "for", "me", "can", "you", "tell", "about"]);
const videoUrl = `https://www.youtube.com/watch?v=${lesson.videoId}`;

type Moment = (typeof lesson.moments)[number];

function timestamp(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function findEvidence(question: string, current: Moment) {
  const words = [...new Set(question.toLowerCase().match(/[a-z0-9]+/g) ?? [])].filter(word => !stopWords.has(word));
  if (!words.length || /current (scene|moment)|what.*screen/i.test(question)) return [current];
  return lesson.moments
    .map(moment => ({ moment, score: words.filter(word => moment.description.toLowerCase().includes(word)).length }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || a.moment.observed_ms - b.moment.observed_ms)
    .slice(0, 3)
    .map(item => item.moment);
}

export default function DemoPage() {
  const [stage, setStage] = useState(0);
  const [replaying, setReplaying] = useState(true);
  const [narrate, setNarrate] = useState(true);
  const [selected, setSelected] = useState<Moment>(lesson.moments[0]);
  const [listMode, setListMode] = useState<"visuals" | "narration">("visuals");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<Moment[] | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [speechMessage, setSpeechMessage] = useState("");
  const player = useRef<VideoHandle | undefined>(undefined);

  useEffect(() => {
    if (!replaying || stage === workflow.length - 1) return;
    const timer = window.setTimeout(() => setStage(value => value + 1), 850);
    return () => window.clearTimeout(timer);
  }, [stage, replaying]);

  function speak(text: string) {
    if (!("speechSynthesis" in window)) {
      setSpeechMessage("Audio narration is unavailable in this browser. The description is shown as text.");
      return;
    }
    player.current?.pause();
    window.speechSynthesis.cancel();
    const line = applyVoice(new SpeechSynthesisUtterance(text));
    setSpeechMessage("Reading cached description.");
    line.onend = () => setSpeechMessage("Description read.");
    line.onerror = () => setSpeechMessage("Audio was interrupted. You can listen again.");
    window.speechSynthesis.speak(line);
  }

  function selectMoment(moment: Moment) {
    setSelected(moment);
    player.current?.seek(moment.observed_ms);
  }

  function ask(text: string) {
    if (!text.trim()) return;
    setQuestion(text);
    setAnswer(findEvidence(text, selected));
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/70 bg-card/60">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <BrandLogo href="/" />
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Link href="/dashboard" className="text-sm font-semibold text-primary hover:underline">Open workspace <ArrowRight className="inline h-4 w-4" /></Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Badge variant="cyan" className="mb-3"><Check className="h-3.5 w-3.5" /> Cached real analysis</Badge>
            <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Try an accessible lesson</h1>
            <p className="mt-2 max-w-2xl text-muted-foreground">Explore a real YouTube video with its saved AI analysis, audio descriptions, and interactive learning tools. No account or new processing required.</p>
          </div>
          <Button variant="outline" onClick={() => { setStage(0); setReplaying(true); }}><RotateCcw className="h-4 w-4" /> Replay workflow</Button>
        </div>

        <Card className="p-5 sm:p-6" aria-label="Cached analysis walkthrough">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <FileVideo className="h-5 w-5 text-primary" />
              <div>
                <h2 className="font-semibold">From link to lesson</h2>
                <a href={videoUrl} target="_blank" rel="noreferrer" className="text-sm text-muted-foreground hover:underline">Original YouTube source <ExternalLink className="inline h-3 w-3" /></a>
              </div>
            </div>
            <span role="status" className="text-sm font-medium text-primary">{stage === workflow.length - 1 ? "Ready to explore" : "Replaying saved processing steps"}</span>
          </div>
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {workflow.map((step, index) => (
              <li key={step.title} className={cn("rounded-xl border p-4 transition-colors", index <= stage ? "border-primary/35 bg-primary/5" : "border-border bg-background/50")} aria-current={index === stage ? "step" : undefined}>
                <div className="mb-3 flex items-center gap-2">
                  <span className={cn("flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold", index <= stage ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                    {index <= stage ? <Check className="h-4 w-4" /> : index + 1}
                  </span>
                  <span className="text-sm font-semibold">{step.title}</span>
                </div>
                <p className="text-sm text-muted-foreground">{step.detail}</p>
              </li>
            ))}
          </ol>
          <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <p>These are the actual saved results of an earlier Gemini analysis.</p>
            <button onClick={() => { setStage(workflow.length - 1); setReplaying(false); }} className="shrink-0 font-semibold text-primary hover:underline">Skip to ready</button>
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <Card className="overflow-hidden p-0">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 sm:p-5">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">YouTube lesson · {timestamp(lesson.durationMs)}</p>
                  <h2 className="mt-1 text-lg font-semibold">{lesson.title}</h2>
                </div>
                <button aria-pressed={narrate} onClick={() => setNarrate(value => !value)} className={cn("flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-medium", narrate ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground")}>
                  <Headphones className="h-4 w-4" /> Narration {narrate ? "on" : "off"}
                </button>
              </div>
              <div className="bg-black">
                <YouTubeLessonPlayer id={lesson.videoId} cues={lesson.gapCues} narrate={narrate} handleRef={player} pause={ms => {
                  if (ms >= 0) setSelected(lesson.moments.filter(moment => moment.observed_ms <= ms).at(-1) ?? lesson.moments[0]);
                }} />
              </div>
              <div className="space-y-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">Visual description · {timestamp(selected.observed_ms)}</p>
                  <Button variant="outline" size="sm" onClick={() => speak(selected.description)}><Volume2 className="h-4 w-4" /> Listen</Button>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">{selected.description}</p>
                <p role="status" className="sr-only">{speechMessage}</p>
                <p className="text-xs text-muted-foreground">Play the video to hear descriptions during estimated gaps. The cached analysis covers {Math.round(lesson.coverage * 100)}% of the source; timestamps are approximate.</p>
              </div>
            </Card>

            <Card className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold">Explore the timeline</h2>
                <div className="flex rounded-lg border border-border p-1" aria-label="Timeline view">
                  <button aria-pressed={listMode === "visuals"} className={cn("rounded-md px-3 py-1.5 text-xs", listMode === "visuals" && "bg-muted font-semibold")} onClick={() => setListMode("visuals")}>Visuals ({lesson.moments.length})</button>
                  <button aria-pressed={listMode === "narration"} className={cn("rounded-md px-3 py-1.5 text-xs", listMode === "narration" && "bg-muted font-semibold")} onClick={() => setListMode("narration")}>Audio cues ({lesson.gapCues.length})</button>
                </div>
              </div>
              <div className="max-h-80 divide-y divide-border overflow-y-auto pr-1">
                {listMode === "visuals" ? lesson.moments.map(moment => (
                  <button key={moment.id} onClick={() => selectMoment(moment)} aria-current={selected.id === moment.id} className={cn("flex w-full items-start gap-3 rounded-md px-2 py-3 text-left hover:bg-muted/60", selected.id === moment.id && "bg-primary/5")}>
                    <span className="min-w-10 pt-0.5 text-xs font-semibold tabular-nums text-primary">{timestamp(moment.observed_ms)}</span>
                    <span className="flex-1 text-sm leading-relaxed">{moment.description}</span>
                    <Play className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  </button>
                )) : lesson.gapCues.map(cue => (
                  <button key={cue.id} onClick={() => { player.current?.seek(cue.gap_start_ms); speak(cue.text); }} className="flex w-full items-start gap-3 rounded-md px-2 py-3 text-left hover:bg-muted/60">
                    <span className="min-w-10 pt-0.5 text-xs font-semibold tabular-nums text-primary">{timestamp(cue.gap_start_ms)}</span>
                    <span className="flex-1 text-sm leading-relaxed">{cue.text}</span><Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  </button>
                ))}
              </div>
            </Card>
          </div>

          <div className="space-y-6">
            <Card className="p-5 sm:p-6">
              <div className="mb-2 flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary" /><h2 className="text-lg font-semibold">Ask the lesson</h2></div>
              <p className="text-sm text-muted-foreground">Search the saved visual evidence and jump to the relevant point in the video.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {questions.map(prompt => <button key={prompt} onClick={() => ask(prompt)} className="rounded-full border border-border px-3 py-2 text-xs font-medium hover:border-primary/60 hover:text-primary">{prompt}</button>)}
              </div>
              <form className="mt-4 flex gap-2" onSubmit={event => { event.preventDefault(); ask(question); }}>
                <Input aria-label="Question about the lesson" value={question} onChange={event => setQuestion(event.target.value)} placeholder="Ask about the video…" />
                <Button type="submit" aria-label="Search saved evidence" disabled={!question.trim()}><Search className="h-4 w-4" /></Button>
              </form>
              <div className="mt-5 space-y-3" aria-live="polite">
                {answer === null ? <p className="rounded-xl bg-muted/50 p-4 text-sm text-muted-foreground">Choose a sample question or type your own to explore the cached lesson.</p>
                  : answer.length === 0 ? <p className="rounded-xl bg-muted/50 p-4 text-sm text-muted-foreground">The saved analysis has no matching evidence. Try a term shown in the video.</p>
                    : <><p className="text-xs font-semibold uppercase tracking-wide text-primary">Matching cached evidence</p>{answer.map(moment => <div key={moment.id} className="rounded-xl border border-border bg-background/50 p-4"><p className="text-sm leading-relaxed">{moment.description}</p><div className="mt-3 flex items-center gap-2"><button className="text-xs font-semibold text-primary hover:underline" onClick={() => selectMoment(moment)}>Watch at {timestamp(moment.observed_ms)} <ChevronRight className="inline h-3 w-3" /></button><button className="ml-auto text-xs font-semibold text-muted-foreground hover:text-primary" onClick={() => speak(moment.description)}>Read aloud</button></div></div>)}</>}
              </div>
            </Card>

            <Card className="p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Check your understanding</h2>
              <p className="mt-2 text-sm text-muted-foreground">What determines the final outcome according to the lesson?</p>
              <div className="mt-4 space-y-2">
                {["The decisions of both players", "Only the first player's decision", "The position of the payoff matrix"].map((option, index) => <button key={option} aria-pressed={choice === option} onClick={() => setChoice(option)} className={cn("w-full rounded-xl border p-3 text-left text-sm transition-colors hover:border-primary/50", choice === option ? index === 0 ? "border-emerald-500/50 bg-emerald-500/10" : "border-amber-500/50 bg-amber-500/10" : "border-border")} >{option}</button>)}
              </div>
              {choice && <p role="status" className="mt-3 text-sm">{choice === "The decisions of both players" ? "Correct! Both players’ choices determine the outcome." : "Try again. The video’s first big idea explains how both choices determine the outcome."} <button onClick={() => player.current?.seek(64000)} className="font-semibold text-primary hover:underline">Review at 1:04.</button></p>}
            </Card>
            <Card className="border-primary/25 bg-primary/5 p-5 sm:p-6">
              <h2 className="font-semibold">Make your own accessible lesson</h2>
              <p className="mb-4 mt-1 text-sm text-muted-foreground">Use the full workspace to analyze your own video, ask live AI questions, or upload a worksheet.</p>
              <Link href="/register"><Button variant="gradient">Get started <ArrowRight className="h-4 w-4" /></Button></Link>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
