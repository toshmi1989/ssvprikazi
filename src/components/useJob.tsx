"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Orb } from "./Orb";
import { fmtUsd } from "@/lib/cost";

export type JobCost = { usd: number | null; tokens: { input: number; output: number; cacheRead: number; cacheWrite: number } } | null;

export type JobStep = { label: string; detail?: string; chars?: number; found?: number; done: boolean };
type Event =
  | { type: "step"; step: string; detail?: string; chars?: number; found?: number }
  | { type: "done"; result: unknown; cost?: JobCost }
  | { type: "error"; message: string };

/** Запуск долгой операции на сервере с потоком сообщений о ходе работы. */
export function useJob() {
  const [steps, setSteps] = useState<JobStep[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [cost, setCost] = useState<JobCost>(null);
  const abort = useRef<AbortController | null>(null);
  const started = useRef(0);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - started.current) / 1000)), 500);
    return () => clearInterval(t);
  }, [running]);

  const run = useCallback(async <T,>(kind: string, body: Record<string, unknown>): Promise<T | null> => {
    setSteps([]);
    setError(null);
    setElapsed(0);
    setCost(null);
    setRunning(true);
    started.current = Date.now();
    const ac = new AbortController();
    abort.current = ac;
    let result: T | null = null;
    const onEvent = (ev: Event) => {
      if (ev.type === "step") {
        setSteps((prev) => {
          const last = prev[prev.length - 1];
          if (last && !last.done && last.label === ev.step) {
            return [...prev.slice(0, -1), { ...last, detail: ev.detail ?? last.detail, chars: ev.chars ?? last.chars, found: ev.found ?? last.found }];
          }
          return [...prev.map((s) => ({ ...s, done: true })), { label: ev.step, detail: ev.detail, chars: ev.chars, found: ev.found, done: false }];
        });
      } else if (ev.type === "done") {
        result = ev.result as T;
        setCost(ev.cost ?? null);
        setSteps((prev) => prev.map((s) => ({ ...s, done: true })));
      } else {
        setError(ev.message);
      }
    };
    try {
      const res = await fetch(`/api/run/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) {
        setError(res.status === 401 ? "Сессия тугади: қайта киринг." : `Сервер хатоси (${res.status})`);
        return null;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (line) onEvent(JSON.parse(line) as Event);
        }
      }
      if (result === null) setError((e) => e ?? "Алоқа иш тугамасидан узилди. Яна уриниб кўринг.");
    } catch (e) {
      if ((e as Error).name === "AbortError") setError("Тўхтатилди.");
      else setError("Сервер билан алоқа йўқ. Яна уриниб кўринг.");
    } finally {
      setRunning(false);
      abort.current = null;
    }
    return result;
  }, []);

  const cancel = useCallback(() => abort.current?.abort(), []);
  const reset = useCallback(() => { setSteps([]); setError(null); }, []);
  return { steps, running, error, elapsed, cost, run, cancel, reset };
}

export type Job = ReturnType<typeof useJob>;

function costLabel(c: JobCost) {
  if (!c) return "";
  if (c.usd === null) return `${(c.tokens.input + c.tokens.cacheRead + c.tokens.cacheWrite + c.tokens.output).toLocaleString("ru")} токен (нарх Созламаларда киритилмаган)`;
  return `харажат ≈ ${fmtUsd(c.usd)}`;
}

const WAIT_HINTS = ["Матнни ўқияпман", "Меъёрлар билан солиштиряпман", "Ибораларни тарозига солаяпман", "Асосларни излаяпман", "Деярли тайёр"];

/** Строка состояния: шар маслаҳатчи, шаги, таймер. */
export function JobProgress({ job, title }: { job: Job; title?: string }) {
  const [hint, setHint] = useState(0);
  useEffect(() => {
    if (!job.running) return;
    const t = setInterval(() => setHint((h) => (h + 1) % WAIT_HINTS.length), 2800);
    return () => clearInterval(t);
  }, [job.running]);

  const [open, setOpen] = useState(false);
  useEffect(() => { if (job.running) setOpen(false); }, [job.running]);
  if (!job.running && job.steps.length === 0 && !job.error) return null;
  const active = job.steps.find((s) => !s.done);
  const finished = !job.running && !job.error && job.steps.length > 0;
  if (finished && !open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="animate-fade-in flex w-full items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-left text-xs text-emerald-800 transition-colors hover:bg-emerald-100">
        <span className="animate-pop">✓</span> Маслаҳатчи иши тугади · {job.elapsed} с{costLabel(job.cost) ? ` · ${costLabel(job.cost)}` : ""} <span className="ml-auto text-emerald-600">қадамларни кўрсатиш</span>
      </button>
    );
  }
  return (
    <div className="animate-pop overflow-hidden rounded-2xl border border-brand-200 bg-white shadow-sm" role="status" aria-live="polite">
      {job.running && <div className="bar-busy h-1" />}
      <div className="p-4 text-sm">
        <div className="flex items-center gap-3">
          <Orb size={30} busy={job.running} />
          <div className="min-w-0 flex-1">
            <div className="font-medium">{title ?? "Маслаҳатчи ишлаяпти"}</div>
            {job.running && <div className="text-xs text-stone-500 truncate">{active?.found ? `${active.found} та изоҳ топилди…` : WAIT_HINTS[hint]}<span className="inline-block w-0 overflow-hidden align-bottom animate-dots">…</span></div>}
          </div>
          <div className="flex items-center gap-3 text-xs text-stone-500 tabular-nums">
            <span>{job.elapsed} с</span>
            {job.running && <button type="button" onClick={job.cancel} className="rounded-full border border-stone-300 px-2.5 py-0.5 hover:bg-stone-100 transition-colors">тўхтатиш</button>}
          </div>
        </div>
        <ol className="mt-3 space-y-2 border-l border-stone-200 pl-4 ml-3.5">
          {job.steps.map((s, i) => (
            <li key={i} className="animate-slide-in relative">
              <span className="absolute -left-[1.45rem] top-0.5 flex size-4 items-center justify-center rounded-full bg-white">
                {s.done ? <span className="text-emerald-600 animate-pop text-xs">✓</span> : job.running ? <span className="inline-block size-3 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" /> : <span className="text-stone-400">•</span>}
              </span>
              <span className={s.done ? "text-stone-500" : "text-stone-900"}>
                {s.label}
                {s.detail && <span className="block text-xs text-stone-500">{s.detail}</span>}
                {!s.done && s.chars != null && s.chars > 0 && s.found == null && <span className="block text-xs text-stone-500">ёзилган белгилар: {s.chars.toLocaleString("ru")}</span>}
              </span>
            </li>
          ))}
          {job.running && job.steps.length === 0 && <li className="text-stone-500">Уланяпман…</li>}
        </ol>
        {job.error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700">{job.error}</p>}
      </div>
    </div>
  );
}
