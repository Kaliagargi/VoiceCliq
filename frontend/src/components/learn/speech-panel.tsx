"use client";

/** "Speech and display" settings and the numbered tutor presets, after Aster's learn workspace, in DrishtiAI colours. */
import * as React from "react";
import { Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { applyVoice, setVoiceSettings, useVoiceSettings, type Verbosity } from "@/lib/voice-settings";
import { Panel, Segmented } from "./widgets";

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
      {label}
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-primary" : "bg-muted")}>
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-[22px]" : "left-0.5")} />
      </button>
    </label>
  );
}

function Slider({ label, value, min, max, step, display, onChange }: {
  label: string; value: number; min: number; max: number; step: number; display: string; onChange: (value: number) => void;
}) {
  const id = React.useId();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm"><label htmlFor={id}>{label}</label>
        <span className="font-mono text-xs text-muted-foreground">{display}</span></div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))}
        className="h-1 w-full cursor-pointer appearance-none rounded-full bg-border accent-primary" />
    </div>
  );
}

export function SpeechPanel({ video }: { video: boolean }) {
  const settings = useVoiceSettings();
  const [voices, setVoices] = React.useState<SpeechSynthesisVoice[]>([]);
  React.useEffect(() => {
    const update = () => setVoices(speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith("en")));
    update();
    speechSynthesis.addEventListener("voiceschanged", update);
    return () => speechSynthesis.removeEventListener("voiceschanged", update);
  }, []);
  return (
    <Panel className="space-y-5 p-5" aria-label="Speech and display">
      <h2 className="flex items-center gap-2 font-display text-base font-semibold tracking-tight">
        <Volume2 className="h-4 w-4 text-primary" />Speech and display</h2>
      {video && <div className="space-y-2">
        <p className="text-sm font-medium">How much should I say?</p>
        <Segmented<Verbosity> id="verbosity" label="How much should I say" value={settings.verbosity}
          onChange={verbosity => setVoiceSettings({ verbosity })}
          options={[{ id: "adaptive", label: "Adaptive" }, { id: "full", label: "Full explanation" }]} />
        <p className="text-xs leading-relaxed text-muted-foreground">{settings.verbosity === "adaptive"
          ? "I speak only in the speaker's natural pauses, about what is on screen."
          : "I pause the video at every described moment and read the full description."}</p>
      </div>}
      <Slider label="Speed" value={settings.rate} min={0.75} max={2} step={0.05} display={`${settings.rate.toFixed(2)}x`}
        onChange={rate => setVoiceSettings({ rate })} />
      <Slider label="Volume" value={settings.volume} min={0} max={1} step={0.05} display={`${Math.round(settings.volume * 100)}%`}
        onChange={volume => setVoiceSettings({ volume })} />
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm"><label htmlFor="voice-choice">Voice <span className="text-muted-foreground">(English)</span></label>
          <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => {
            speechSynthesis.cancel(); speechSynthesis.speak(applyVoice(new SpeechSynthesisUtterance("This is how I will sound.")));
          }}>Test</button></div>
        <select id="voice-choice" value={settings.voice} onChange={e => setVoiceSettings({ voice: e.target.value })}
          className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm">
          <option value="">Best available</option>
          {voices.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
        </select>
      </div>
      <div className="space-y-3 border-t border-border pt-4">
        {video && <Switch label="Speak descriptions automatically" checked={settings.auto} onChange={auto => setVoiceSettings({ auto })} />}
        <Switch label="High contrast" checked={settings.contrast} onChange={contrast => setVoiceSettings({ contrast })} />
      </div>
    </Panel>
  );
}

/** Numbered quick questions; keys 1 to 8 ask them too. */
export function PresetQuestions({ presets, onAsk, disabled }: { presets: string[]; onAsk: (question: string) => void; disabled?: boolean }) {
  return (
    <ul className="grid grid-cols-2 gap-2" aria-label="Quick questions">
      {presets.map((preset, i) => <li key={preset}>
        <button type="button" disabled={disabled} onClick={() => onAsk(preset)}
          className="flex w-full items-center gap-2 rounded-xl border border-border bg-background/60 px-3 py-2 text-left text-xs transition-colors hover:border-foreground/40 disabled:opacity-50">
          <kbd className="rounded bg-muted px-1.5 font-mono text-[10px] text-muted-foreground">{i + 1}</kbd>
          <span className="truncate">{preset}</span>
        </button>
      </li>)}
    </ul>
  );
}
