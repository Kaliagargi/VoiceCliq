"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { isAxiosError } from "axios";
import { Button, Card, Input } from "@/components/ui";
import api from "@/services/api";
import { useAuthStore } from "@/stores/auth.store";

// Empty string = same origin (Profile A host serves /lessons behind the same CloudFront domain).
const baseURL = (process.env.NEXT_PUBLIC_LESSON_API ?? "http://localhost:8000").replace(/\/$/, "");
type Entry = { id: string; title: string; approved: boolean };
type Block = { id: string; text?: string; description?: string; observed_ms?: number };
type Lesson = {
  mode: string; warnings?: string[];
  pending?: {key: string; page?: number; candidate: Record<string, unknown>}[];
  lesson_id: string; approved: boolean; notice: string; video_id?: string;
  pages?: { page: number; blocks: Block[] }[]; moments?: Block[];
};
type Player = { getCurrentTime(): number; destroy(): void };
type Youtube = { Player: new (el: HTMLElement, options: {
  videoId: string; events: { onStateChange(event: {data: number; target: Player}): void }
}) => Player };

function Video({ id, pause }: { id: string; pause: (ms: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const callback = useRef(pause);
  useEffect(() => { callback.current = pause; }, [pause]);
  useEffect(() => {
    const root = host.current!;
    if (!document.getElementById("youtube-api")) {
      const script = document.createElement("script");
      script.id = "youtube-api";
      script.src = "https://www.youtube.com/iframe_api";
      document.head.append(script);
    }
    let player: Player | undefined;
    const timer = setInterval(() => {
      const yt = (window as Window & { YT?: Youtube }).YT;
      if (!yt?.Player) return;
      clearInterval(timer);
      player = new yt.Player(root.appendChild(document.createElement("div")), {
        videoId: id, events: { onStateChange(e) {
          if (e.data === 2 || e.data === 0) callback.current(Math.floor(e.target.getCurrentTime()*1000));
          if (e.data === 1) callback.current(-1);
        } },
      });
    }, 200);
    return () => { clearInterval(timer); player?.destroy(); };
  }, [id]);
  return <div ref={host} className="aspect-video [&_iframe]:h-full [&_iframe]:w-full" />;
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

type Recognition = {
  processLocally: boolean; lang: string; start(): void;
  onresult(e: { results: { transcript: string }[][] }): void;
  onerror(): void;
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
    if (request === sequence.current) { show(res.data); decide({}); }
  }
  function dictate() {
    const w = window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Engine = w.SpeechRecognition || w.webkitSpeechRecognition;
    const failure = () => say("On-device speech is unavailable. Install an English speech pack or type below.");
    if (!Engine) return failure();
    const mic = new Engine();
    if (!("processLocally" in mic)) return failure();
    mic.processLocally = true;
    mic.lang = "en-US";
    mic.onresult = e => { type(e.results[0][0].transcript); say("Check the transcript before submitting."); };
    mic.onerror = failure;
    try { mic.start(); say("Listening on this device…"); } catch { failure(); }
  }
  function submit(mode: "ask" | "practice" | "check") {
    void run(async () => {
      const request = sequence.current;
      const {data} = await api.post("/lessons/"+lesson?.lesson_id+"/tutor", {
        item, ms, epoch: epoch.current, cursor_x: coordinate ? Number(coordinate) : undefined, choice: choice || undefined, ...rubric.current, question: mode === "ask" ? input : undefined,
        answer: mode === "check" ? input : undefined,
      }, { baseURL, timeout: 90000 });
      if (request !== sequence.current) return;
      if (mode === "practice") { rubric.current = {practice_id: data.item_id, version: data.version}; practice(data.prompt); type(""); return; }
      if (mode === "check") return say(data.correct ? "Correct!" : data.hint);
      const sources = data.citations.map((c: {page?: number; block_id?: string; time_ms: number}) =>
        c.page ? "Page "+c.page+" ? "+c.block_id : c.time_ms/1000+" seconds");
      say(data.clarification || [data.answer || "I can?t verify that from the selected material.", ...sources].join(" ? "));
    });
  }
  function block(b: Block) {
    const text = b.description || b.text || b.id;
    return <div key={b.id} className="space-y-2">
      <button className="w-full rounded-xl border p-4 text-left whitespace-pre-wrap aria-pressed:border-primary aria-pressed:bg-muted"
        aria-pressed={item === b.id} disabled={busy} onClick={() => reset(b.id)}>
        {b.observed_ms !== undefined && <strong>{b.observed_ms/1000}s · </strong>}{text}
      </button>
      <Button variant="outline" onClick={() => { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(text)); }}>Listen</Button>
    </div>;
  }
  return <div className="mx-auto max-w-4xl space-y-6">
    <h1 className="font-display text-3xl font-bold">Worksheet &amp; YouTube lessons</h1>
    <Card className="space-y-4 p-6">
      <p>Prepared demo · Use curves.pdf or https://youtu.be/OU3XJsNX6HI for guided practice. A teacher reviews each new lesson.</p>
      <form className="space-y-3" onSubmit={e => {
        e.preventDefault();
        const body = new FormData(e.currentTarget);
        if (!(body.get("file") as File).size) body.delete("file");
        void run(async () => {
          const res = await api.post("/lessons", body, {baseURL, timeout: 600000, headers: {"Content-Type": undefined}});
          await refresh();
          show(undefined);
          await open(res.data.id);
        });
      }}>
        <label>Worksheet PDF · up to 20 MiB and 20 pages<Input name="file" type="file" accept="application/pdf" /></label>
        <label>Or paste a YouTube link<Input name="url" type="url" placeholder="https://youtu.be/…" defaultValue={prefillUrl} key={prefillUrl} /></label>
        <Button variant="gradient" disabled={busy}>Submit lesson</Button>
      </form>
      <Button variant="outline" disabled={busy} onClick={() => void run(refresh)}>Refresh library</Button>
      {entries.map(e => <button key={e.id} disabled={busy} className="block text-left underline"
        onClick={() => void run(async () => { show(undefined); await open(e.id); })}>
        {e.title} · {e.approved ? "Approved" : "Awaiting review"}</button>)}
    </Card>
    {lesson && <Card className="space-y-4 p-6">
      <p className="font-semibold">{lesson.mode === "live" ? "Live analysis" : "Prepared demo"}</p>
      {lesson.warnings?.map((warning, i) => <p key={i}>{warning}</p>)}
      {lesson.notice && <p>{lesson.notice}</p>}
      {lesson.video_id && <>
        <Video id={lesson.video_id} pause={position => void run(() => open(lesson.lesson_id, position))}/>
        <p>Pause to select a description. The demo’s first cue is at 2:00.</p>
        {lesson.moments?.filter(m => reviewer && !lesson.approved || (m.observed_ms ?? 0) <= ms).map(block)}
      </>}
      {lesson.pages && <Worksheet key={lesson.lesson_id} id={lesson.lesson_id} />}
      {lesson.pages?.map(p => <section key={p.page} className="space-y-3">
        <h2 className="font-bold">Page {p.page}</h2>{p.blocks.map(block)}
      </section>)}
      {lesson.pending?.map(({key, candidate, page}) => <fieldset className="rounded-xl border p-4" key={key}>
        <legend>{page ? "Page "+page : "Video observation"}</legend>
        <dl>{Object.entries(candidate).filter(([,v]) => v != null && String(v).length > 0).map(([field,value]) =>
          <div key={field} className="my-2 break-words"><dt className="font-medium">{field.replaceAll("_"," ")}</dt>
            <dd>{typeof value === "object" ? JSON.stringify(value) : String(value)}</dd></div>)}</dl>
        {["Accept","Reject"].map(action => <label className="mr-5" key={action}>
          <input type="radio" name={key} checked={decisions[key] === action} onChange={() => decide(prev => ({...prev,[key]:action}))}/> {action}
        </label>)}
      </fieldset>)}
      {!lesson.approved && reviewer && <Button disabled={busy || lesson.pending?.some(p => !decisions[p.key])} onClick={() => void run(async () => {
        await api.post("/lessons/"+lesson.lesson_id+"/approve", {
          reviewed: Object.keys(decisions), rejected: Object.keys(decisions).filter(k => decisions[k] === "Reject"),
        }, {baseURL, timeout: 600000});
        await refresh(); await open(lesson.lesson_id);
      })}>I reviewed this lesson · Approve</Button>}
      {lesson.approved && item && <>
        <p>{prompt || "Ask about the selection. Try “Where is the minimum?”"}</p>
        {!prompt && lesson.mode === "live" && lesson.pages && <Input type="number" step="any" aria-label="Graph x coordinate" placeholder="Optional graph x coordinate" value={coordinate} onChange={e => { epoch.current++; setCoordinate(e.target.value); }}/>}
        {!prompt && lesson.mode === "live" && <Input placeholder="Optional practice focus, e.g. dashed curve" aria-label="Practice focus" value={choice} onChange={e => choose(e.target.value)}/>}
        <Input aria-label="Question or practice answer" value={input} onChange={e => type(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={dictate}>Speak locally</Button>
          <Button disabled={busy || !input.trim()} onClick={() => submit(prompt ? "check":"ask")}>{prompt ? "Check answer":"Ask"}</Button>
          <Button disabled={busy} variant="outline" onClick={() => prompt ? reset(item) : submit("practice")}>{prompt ? "Back to questions":"Practice"}</Button>
        </div>
      </>}
    </Card>}
    <p role="status">{busy ? "Working…" : message}</p>
  </div>;
}
