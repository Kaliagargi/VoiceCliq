import Link from "next/link";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";

export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-12 bg-background">
      {/* Left Brand Panel */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 p-10 text-slate-100 lg:col-span-5 lg:flex">
        <div className="relative z-10">
          <Link href="/" className="inline-flex items-center gap-2.5 text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-400 shadow-lg">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="font-display text-xl font-bold">
              Drishti<span className="text-cyan-300">AI</span>
            </span>
          </Link>
        </div>

        <div className="relative z-10 space-y-6">
          <h2 className="font-display text-3xl font-bold leading-tight">
            Learn without limitations.
          </h2>
          <p className="text-sm leading-relaxed text-indigo-100/80">
            Access your private video library, synchronized audio descriptions, searchable
            transcripts, and personalized listening settings in one accessible workspace.
          </p>
          <ul className="space-y-3 text-sm text-indigo-100/90">
            {[
              "Protected by Amazon Cognito JWT authentication",
              "Private encrypted S3 video and audio storage",
              "Tailored voice, speed, contrast, and motion controls",
            ].map((item) => (
              <li key={item} className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-xs text-slate-400">
          DrishtiAI Accessible Learning Platform
        </p>

        {/* Subtle radial glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-cyan-500/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-20 top-1/3 h-72 w-72 rounded-full bg-violet-600/20 blur-3xl"
        />
      </aside>

      {/* Right Form Panel */}
      <div className="flex flex-col lg:col-span-7">
        <header className="flex items-center justify-between px-6 py-4">
          <div className="lg:hidden">
            <BrandLogo href="/" />
          </div>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>

        <main
          id="main-content"
          className="flex flex-1 items-center justify-center px-4 pb-12 pt-4 sm:px-8"
        >
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 shadow-sm">
            <h1 className="font-display text-2xl font-bold tracking-tight">{title}</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>
            <div className="mt-6">{children}</div>
          </div>
        </main>
      </div>
    </div>
  );
}
