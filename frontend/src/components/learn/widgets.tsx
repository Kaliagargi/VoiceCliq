"use client";

/**
 * Learning-surface widgets after the Aster reader (github.com/AuvroIslam/Aster, src/components/study and
 * src/components/motion), drawn in DrishtiAI's own colours: Aster's ink, line and bloom tokens map to
 * foreground, border and primary here.
 */
import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/** A bordered surface; the learning pages are built from these. */
export function Panel({ className, ...props }: React.ComponentProps<"section">) {
  return <section className={cn("rounded-2xl border border-border bg-card text-card-foreground", className)} {...props} />;
}

/** "A voice is talking right now", for the sighted and low-vision people watching alongside. */
export function Waveform({ active = true, bars = 5, className }: { active?: boolean; bars?: number; className?: string }) {
  const reduced = useReducedMotion();
  return (
    <span className={cn("inline-flex h-4 items-center gap-[3px]", className)} aria-hidden>
      {Array.from({ length: bars }).map((_, i) => (
        <motion.span key={i} className="w-[3px] rounded-full bg-current" initial={{ height: "35%" }}
          animate={active && !reduced ? { height: ["35%", "100%", "45%", "85%", "35%"] } : { height: active ? "70%" : "35%" }}
          transition={active && !reduced ? { duration: 1.1, repeat: Infinity, ease: "easeInOut", delay: i * 0.11 } : { duration: 0.2 }} />
      ))}
    </span>
  );
}

/** Small ring spinner for "thinking". */
export function Spinner({ className }: { className?: string }) {
  return <motion.span aria-hidden animate={{ rotate: 360 }} transition={{ duration: 1.6, repeat: Infinity, ease: "linear" }}
    className={cn("inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-border border-t-primary", className)} />;
}

/** A keyboard key in running text. */
export function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-muted-foreground">{children}</kbd>;
}

/** What the learning surface is doing, on screen and in the accessibility tree. */
export function StatusPill({ state, label }: { state: "speaking" | "listening" | "thinking"; label: string }) {
  return (
    <span aria-live="polite" className="flex shrink-0 items-center gap-2 rounded-full border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground">
      {state === "thinking" ? <Spinner className="h-3 w-3" /> : <Waveform bars={4} className="h-3 text-primary" />}
      {label}
    </span>
  );
}

/** Rounded pill action. `active` marks a running mode (reading, listening) in the primary colour. */
export function PillButton({ active, solid, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; solid?: boolean }) {
  return (
    <button className={cn(
      "inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50",
      solid ? "border-transparent bg-foreground font-medium text-background hover:opacity-90"
        : active ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-foreground/40",
      className)} {...props} />
  );
}

/** Segmented tabs with a sliding indicator. */
export function Segmented<T extends string>({ value, options, onChange, label, id }: {
  value: T; options: { id: T; label: string; icon?: React.ComponentType<{ className?: string }> }[];
  onChange: (value: T) => void; label: string; id: string;
}) {
  return (
    <div className="flex gap-1 rounded-full border border-border bg-card p-1" role="tablist" aria-label={label}>
      {options.map(option => (
        <button key={option.id} role="tab" aria-selected={value === option.id} onClick={() => onChange(option.id)}
          className={cn("relative flex flex-1 items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium transition-colors",
            value === option.id ? "text-background" : "text-muted-foreground hover:text-foreground")}>
          {value === option.id && <motion.span layoutId={id} transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="absolute inset-0 rounded-full bg-foreground" />}
          <span className="relative z-10 flex items-center gap-2">{option.icon && <option.icon className="h-4 w-4" />}{option.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Small uppercase caption. */
export function MicroLabel({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-[0.6875rem] uppercase tracking-[0.18em] text-muted-foreground", className)} {...props} />;
}

/** Placeholder lines while a model works, so the wait reads as a wait. */
export function SkeletonLines({ widths = [100, 92, 64] }: { widths?: number[] }) {
  return (
    <div className="space-y-2" aria-hidden>
      {widths.map(width => <motion.div key={width} animate={{ opacity: [0.25, 0.6, 0.25] }}
        transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }} className="h-2 rounded-full bg-border" style={{ width: `${width}%` }} />)}
    </div>
  );
}

/**
 * The wait while a new lesson is analysed (after Aster's Processing panel): the current step, a thin progress
 * line, and every step with its state, so a long first analysis is narrated instead of a bare "Working…".
 */
export function AnalysisProgress({ title, steps, active, detail, elapsed }: {
  title: string; steps: string[]; active: number; detail?: string; elapsed: number;
}) {
  const percent = Math.round(Math.min(96, ((active + 0.5) / steps.length) * 100));
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  return (
    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} aria-live="polite"
      className="rounded-2xl border border-border bg-card p-8 text-card-foreground">
      <div className="flex items-center gap-3">
        <Spinner />
        <p className="text-sm font-medium">{title}: {steps[active]}{detail ? ` · ${detail}` : ""}</p>
        <span className="ml-auto font-mono text-xs text-muted-foreground">{clock}</span>
      </div>
      <div className="mt-5 h-[3px] overflow-hidden rounded-full bg-border" role="progressbar" aria-label="Analysis progress"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <motion.div className="h-full bg-primary" animate={{ width: `${Math.max(4, percent)}%` }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} />
      </div>
      <ul className="mt-6 space-y-2.5">
        {steps.map((label, i) => (
          <li key={label} className="flex items-center gap-3">
            <span className={cn("h-1.5 w-1.5 rounded-full transition-colors duration-500",
              i < active ? "bg-primary" : i === active ? "bg-foreground" : "bg-border")} />
            <span className={cn("text-sm transition-colors duration-500", i <= active ? "text-muted-foreground" : "text-muted-foreground/40")}>{label}</span>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
        This happens once. Everything is saved, so opening the lesson again is instant.</p>
    </motion.section>
  );
}
