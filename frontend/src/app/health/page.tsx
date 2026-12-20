"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Loader2, Server, XCircle } from "lucide-react";
import api from "@/services/api";
import { BrandLogo } from "@/components/brand/logo";
import { Badge, Button, Card } from "@/components/ui";

interface HealthData {
  status: string;
  environment: string;
  modes: { auth: string; aws: string; aiService: string };
  timestamp: string;
}

export default function HealthPage() {
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [message, setMessage] = useState("Checking backend connectivity...");
  const [data, setData] = useState<HealthData | null>(null);

  useEffect(() => {
    api
      .get("/health")
      .then((res) => {
        setState("ok");
        setMessage(res.data?.message || "Backend is reachable");
        setData(res.data?.data ?? null);
      })
      .catch(() => {
        setState("error");
        setMessage("Unable to reach the DrishtiAI backend API.");
      });
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card/70 px-6 py-4">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <BrandLogo href="/" />
          <Link href="/">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back home
            </Button>
          </Link>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-2xl px-4 py-16">
        <Card className="p-8">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Server className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="font-display text-2xl font-bold">System Status</h1>
              <p className="text-sm text-muted-foreground">Live backend integration &amp; mode check</p>
            </div>
          </div>

          <div
            role="status"
            aria-live="polite"
            className="mt-6 flex items-center gap-3 rounded-xl border border-border bg-muted/50 p-4"
          >
            {state === "loading" && <Loader2 className="h-5 w-5 animate-spin text-primary" />}
            {state === "ok" && <CheckCircle2 className="h-5 w-5 text-emerald-500" />}
            {state === "error" && <XCircle className="h-5 w-5 text-destructive" />}
            <span className="font-medium">{message}</span>
          </div>

          {data && (
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border p-3.5">
                <div className="text-xs text-muted-foreground">Environment</div>
                <div className="mt-1 font-mono text-sm font-semibold">{data.environment}</div>
              </div>
              <div className="rounded-xl border border-border p-3.5">
                <div className="text-xs text-muted-foreground">Auth Mode</div>
                <Badge className="mt-1">{data.modes.auth}</Badge>
              </div>
              <div className="rounded-xl border border-border p-3.5">
                <div className="text-xs text-muted-foreground">AWS Services Mode</div>
                <Badge variant="cyan" className="mt-1">{data.modes.aws}</Badge>
              </div>
              <div className="rounded-xl border border-border p-3.5">
                <div className="text-xs text-muted-foreground">AI Service Boundary</div>
                <Badge variant="secondary" className="mt-1">{data.modes.aiService}</Badge>
              </div>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}
