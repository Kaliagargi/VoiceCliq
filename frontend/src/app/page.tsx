"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  CheckCircle2,
  Eye,
  Headphones,
  Keyboard,
  Layers,
  MessageSquareText,
  Play,
  ShieldCheck,
  Sparkles,
  SlidersHorizontal,
  UploadCloud,
  Volume2,
  Workflow,
} from "lucide-react";
import { BrandLogo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge, Button, Card } from "@/components/ui";

const FEATURES = [
  {
    icon: BookOpen,
    title: "Accessible Videos",
    description:
      "Turn lecture recordings, lab demos, and slide presentations into structured, screen-reader-friendly learning experiences.",
    accent: "from-indigo-500/15 to-blue-500/15 text-indigo-600 dark:text-indigo-400",
  },
  {
    icon: Headphones,
    title: "Audio Descriptions",
    description:
      "Listen to timestamp-synchronized spoken descriptions of diagrams, equations, charts, and on-screen visual changes.",
    accent: "from-violet-500/15 to-purple-500/15 text-violet-600 dark:text-violet-400",
  },
  {
    icon: MessageSquareText,
    title: "Interactive Learning",
    description:
      "Navigate lessons with clickable transcripts, keyboard shortcuts, timeline markers, and an integrated tutor interface boundary.",
    accent: "from-cyan-500/15 to-sky-500/15 text-cyan-600 dark:text-cyan-400",
  },
  {
    icon: Layers,
    title: "Contextual Learning",
    description:
      "Pair spoken narration with exact moments in the video timeline so every question and description stays anchored to the scene.",
    accent: "from-blue-500/15 to-indigo-500/15 text-blue-600 dark:text-blue-400",
  },
  {
    icon: SlidersHorizontal,
    title: "Personalized Experience",
    description:
      "Customize speech speed, voice selection, description verbosity, high contrast mode, font scaling, and reduced motion.",
    accent: "from-emerald-500/15 to-teal-500/15 text-emerald-600 dark:text-emerald-400",
  },
];

const PIPELINE_STEPS = [
  {
    step: "01",
    icon: UploadCloud,
    title: "Upload privately",
    description:
      "Drag and drop educational videos directly to encrypted Amazon S3 storage using short-lived presigned and multipart URLs.",
  },
  {
    step: "02",
    icon: Workflow,
    title: "Extract media & transcribe",
    description:
      "An ECS Fargate FFmpeg worker extracts audio, thumbnails, and deduplicated keyframes while Amazon Transcribe generates timestamped transcripts.",
  },
  {
    step: "03",
    icon: AudioLines,
    title: "Validate & synthesize speech",
    description:
      "Descriptions received via the versioned AI contract are validated and converted into private audio tracks with Amazon Polly.",
  },
  {
    step: "04",
    icon: Play,
    title: "Learn without drift",
    description:
      "Our synchronized player aligns video playback, transcripts, and audio descriptions with full keyboard and screen-reader support.",
  },
];

const ACCESSIBILITY_PILLARS = [
  { icon: Keyboard, title: "Full Keyboard Navigation", text: "Play, pause, seek, toggle descriptions, and jump between visual moments without a mouse." },
  { icon: Eye, title: "WCAG 2.2 AA Minded", text: "Semantic landmarks, high-contrast mode, visible focus indicators, and scalable typography." },
  { icon: Volume2, title: "Independent Audio Controls", text: "Adjust description volume, speech rate, voice preference, and auto-play independently from video." },
  { icon: ShieldCheck, title: "Private & Secure Assets", text: "Videos, transcripts, and generated audio are stored in private encrypted buckets behind authenticated APIs." },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-border/70 glass-panel">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <BrandLogo href="/" />
          <nav aria-label="Primary navigation" className="hidden items-center gap-7 text-sm font-medium md:flex">
            <a href="#features" className="text-muted-foreground transition-colors hover:text-foreground">
              Features
            </a>
            <a href="#how-it-works" className="text-muted-foreground transition-colors hover:text-foreground">
              How it works
            </a>
            <a href="#accessibility" className="text-muted-foreground transition-colors hover:text-foreground">
              Accessibility
            </a>
            <Link href="/demo" className="font-semibold text-primary transition-colors hover:underline">
              Try it
            </Link>
            <Link href="/health" className="text-muted-foreground transition-colors hover:text-foreground">
              System Status
            </Link>
          </nav>
          <div className="flex items-center gap-2 sm:gap-3">
            <ThemeToggle />
            <Link href="/login">
              <Button variant="ghost" size="sm">
                Sign in
              </Button>
            </Link>
            <Link href="/register">
              <Button variant="gradient" size="sm">
                Get started
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1">
        {/* Hero Section */}
        <section className="hero-grid-bg relative overflow-hidden border-b border-border/60">
          <div className="mx-auto max-w-7xl px-4 pb-20 pt-16 sm:px-6 sm:pb-28 sm:pt-24 lg:px-8">
            <div className="grid items-center gap-12 lg:grid-cols-12">
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45 }}
                className="lg:col-span-6"
              >
                <Badge variant="cyan" className="mb-5">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Accessible EdTech Platform
                </Badge>

                <h1 className="font-display text-4xl font-extrabold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
                  Learn without{" "}
                  <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 bg-clip-text text-transparent">
                    limitations.
                  </span>
                </h1>

                <p className="mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                  Transform educational videos into accessible learning experiences with synchronized
                  audio descriptions and interactive learning tools.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <Link href="/demo">
                    <Button variant="gradient" size="lg">
                      <Play className="h-4 w-4" aria-hidden="true" />
                      Try it now
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </Link>
                  <Link href="/register">
                    <Button variant="outline" size="lg">
                      Start learning free
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </Link>
                  <Link href="/dashboard" className="text-sm font-semibold text-primary hover:underline">Open workspace</Link>
                </div>

                <ul className="mt-8 grid gap-2.5 text-sm text-muted-foreground sm:grid-cols-2">
                  {[
                    "Private encrypted S3 uploads",
                    "Synchronized Polly audio tracks",
                    "Keyboard-first video workspace",
                    "Versioned AI integration boundary",
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </motion.div>

              {/* Product Preview Card */}
              <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.1 }}
                className="lg:col-span-6"
              >
                <div className="relative rounded-3xl border border-border/80 bg-card/90 p-3 shadow-2xl shadow-indigo-950/15">
                  <div className="overflow-hidden rounded-2xl border border-border bg-slate-950 text-slate-100">
                    {/* Top window bar */}
                    <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5 text-xs text-slate-400">
                      <div className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-rose-500/70" />
                        <span className="h-2.5 w-2.5 rounded-full bg-amber-500/70" />
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/70" />
                        <span className="ml-2 font-mono text-[11px] text-slate-400">
                          workspace / learning-player
                        </span>
                      </div>
                      <span className="rounded-full bg-cyan-500/20 px-2 py-0.5 text-[10px] font-medium text-cyan-300">
                        AD Sync Preview
                      </span>
                    </div>

                    {/* Preview Canvas */}
                    <div className="grid sm:grid-cols-5">
                      <div className="relative flex flex-col justify-between bg-gradient-to-br from-slate-900 via-indigo-950/70 to-slate-950 p-5 sm:col-span-3">
                        <div className="flex items-center justify-between">
                          <span className="rounded-md bg-white/10 px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-indigo-200">
                            Graph Segment
                          </span>
                          <span className="font-mono text-xs text-slate-400">00:45 / 10:00</span>
                        </div>

                        {/* Minimal geometric wave / graph illustration */}
                        <div className="my-6 flex h-32 items-end gap-2 rounded-xl border border-white/10 bg-black/25 p-4">
                          {[24, 38, 46, 58, 66, 76, 84, 92].map((h, i) => (
                            <div
                              key={h}
                              className="flex-1 rounded-t-md bg-gradient-to-t from-indigo-600 via-violet-500 to-cyan-400 opacity-85"
                              style={{ height: `${h}%`, animationDelay: `${i * 80}ms` }}
                            />
                          ))}
                        </div>

                        {/* Timeline bar with AD markers */}
                        <div>
                          <div className="relative h-1.5 rounded-full bg-white/15">
                            <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400" />
                            <span className="absolute -top-1 left-[18%] h-3.5 w-1.5 rounded-full bg-violet-400" />
                            <span className="absolute -top-1 left-[40%] h-3.5 w-1.5 rounded-full bg-cyan-300 ring-2 ring-cyan-300/40" />
                            <span className="absolute -top-1 left-[72%] h-3.5 w-1.5 rounded-full bg-violet-400" />
                          </div>
                          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                            <span className="inline-flex items-center gap-1.5 text-cyan-300">
                              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Audio description active
                            </span>
                            <span>1.0x speed</span>
                          </div>
                        </div>
                      </div>

                      {/* Side panel preview */}
                      <div className="border-t border-white/10 bg-slate-900/95 p-4 sm:col-span-2 sm:border-l sm:border-t-0">
                        <div className="mb-3 flex gap-2 border-b border-white/10 pb-2 text-[11px] font-medium">
                          <span className="text-indigo-300">Descriptions</span>
                          <span className="text-slate-500">Transcript</span>
                          <span className="text-slate-500">Tutor</span>
                        </div>
                        <div className="space-y-2.5 text-xs">
                          <div className="rounded-xl border border-white/5 bg-white/5 p-2.5">
                            <div className="font-mono text-[10px] text-slate-400">00:12 • slide_text</div>
                            <p className="mt-1 text-slate-300">
                              Title slide introducing lesson objectives and key variables.
                            </p>
                          </div>
                          <div className="rounded-xl border border-cyan-400/35 bg-cyan-500/10 p-2.5">
                            <div className="font-mono text-[10px] text-cyan-300">00:45 • graph • Active</div>
                            <p className="mt-1 text-slate-100">
                              Positive linear graph displayed with time on the horizontal axis.
                            </p>
                          </div>
                          <div className="rounded-xl border border-white/5 bg-white/5 p-2.5 opacity-60">
                            <div className="font-mono text-[10px] text-slate-400">02:18 • equation</div>
                            <p className="mt-1 text-slate-300">
                              Formula annotation written beside the plotted slope.
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* Features Section */}
        <section id="features" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="default" className="mb-3">Platform Capabilities</Badge>
            <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
              Designed for inclusive, modern learning
            </h2>
            <p className="mt-4 text-muted-foreground">
              Every layer of DrishtiAI is built around clarity, synchronization, and learner control.
            </p>
          </div>

          <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature, index) => {
              const Icon = feature.icon;
              return (
                <motion.div
                  key={feature.title}
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.35, delay: index * 0.05 }}
                >
                  <Card className="h-full p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md">
                    <div className={`mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${feature.accent}`}>
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h3 className="font-display text-lg font-semibold">{feature.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      {feature.description}
                    </p>
                  </Card>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="border-y border-border/70 bg-muted/40">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <Badge variant="secondary" className="mb-3">Architecture Workflow</Badge>
              <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
                How DrishtiAI processes every video
              </h2>
              <p className="mt-4 text-muted-foreground">
                Asynchronous AWS orchestration keeps uploads fast, secure, and resilient at scale.
              </p>
            </div>

            <div className="mt-14 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              {PIPELINE_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <Card key={item.step} className="relative p-6">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="font-mono text-xs font-semibold text-muted-foreground">
                        {item.step}
                      </span>
                    </div>
                    <h3 className="mt-4 font-display text-base font-semibold">{item.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      {item.description}
                    </p>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* Accessibility Section */}
        <section id="accessibility" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <Badge variant="cyan" className="mb-3">Accessibility First</Badge>
              <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
                Accessibility is the foundation, not an add-on
              </h2>
              <p className="mt-4 text-muted-foreground">
                Built with semantic structure, ARIA live announcements, high-contrast support,
                reduced-motion controls, and screen-reader-tested workflows throughout the dashboard
                and video workspace.
              </p>
              <div className="mt-6">
                <Link href="/register">
                  <Button variant="default">
                    Create your account
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </Link>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
              {ACCESSIBILITY_PILLARS.map((pillar) => {
                const Icon = pillar.icon;
                return (
                  <Card key={pillar.title} className="p-5">
                    <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
                    <h3 className="mt-3 font-semibold">{pillar.title}</h3>
                    <p className="mt-1.5 text-sm text-muted-foreground">{pillar.text}</p>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* CTA Banner */}
        <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6 lg:px-8">
          <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-violet-600 to-blue-700 px-8 py-14 text-center text-white shadow-xl">
            <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
              Ready to make your videos accessible?
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-indigo-100">
              Upload your first educational video, review its synchronized audio descriptions, and
              tailor your listening experience.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-4">
              <Link href="/demo">
                <Button size="lg" className="bg-white text-indigo-700 hover:bg-indigo-50">
                  Try the cached lesson
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Link>
              <Link href="/register">
                <Button size="lg" variant="outline" className="border-white/30 bg-white/10 text-white hover:bg-white/20">
                  Get started
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Link>
              <Link href="/login">
                <Button
                  size="lg"
                  variant="outline"
                  className="border-white/30 bg-white/10 text-white hover:bg-white/20"
                >
                  Sign in
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-card/50">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:px-6 lg:px-8">
          <BrandLogo href="/" showTagline />
          <div className="flex flex-wrap items-center gap-6">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#how-it-works" className="hover:text-foreground">How it works</a>
            <a href="#accessibility" className="hover:text-foreground">Accessibility</a>
            <Link href="/health" className="hover:text-foreground">API Status</Link>
            <Link href="/dashboard" className="hover:text-foreground">Dashboard</Link>
          </div>
          <p className="text-xs">&copy; 2026 DrishtiAI. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
