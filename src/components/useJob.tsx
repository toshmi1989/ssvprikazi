"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type JobStep = { label: string; detail?: string; chars?: number; found?: number; done: boolean };
type Event =
  | { type: "step"; step: string; detail?: string; chars?: number; found?: number }
  | { type: "done"; result: unknown }
  | { type: "error"; message: string };

/** Запуск долгой операции на сервере с потоком сообщений о ходе работы. */
export function useJob() {
  const [steps, setSteps] = useState<JobStep[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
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
        setError(res.status === 401 ? "Сессия закончилась: войдите заново." : `Ошибка сервера (${res.status})`);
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
      if (result === null) setError((e) => e ?? "Соединение прервалось до конца работы. Попробуйте ещё раз.");
    } catch (e) {
      if ((e as Error).name === "AbortError") setError("Остановлено.");
      else setError("Нет связи с сервером. Попробуйте ещё раз.");
    } finally {
      setRunning(false);
      abort.current = null;
    }
    return result;
  }, []);

  const cancel = useCallback(() => abort.current?.abort(), []);
  const reset = useCallback(() => { setSteps([]); setError(null); }, []);
  return { steps, running, error, elapsed, run, cancel, reset };
}

export type Job = ReturnType<typeof useJob>;

export function JobProgress({ job, title }: { job: Job; title?: string }) {
  if (!job.running && job.steps.length === 0) return null;
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-4 text-sm" role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <div className="font-medium">{title ?? "Наставник работает"}</div>
        <div className="flex items-center gap-3 text-xs text-stone-500">
          <span>{job.elapsed} с</span>
          {job.running && (
            <button type="button" onClick={job.cancel} className="underline hover:text-stone-800">остановить</button>
          )}
        </div>
      </div>
      <ol className="mt-3 space-y-2">
        {job.steps.map((s, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-0.5 w-4 shrink-0 text-center">
              {s.done ? <span className="text-emerald-600">✓</span> : job.running ? <span className="inline-block size-3 animate-spin rounded-full border-2 border-stone-300 border-t-stone-800" /> : <span className="text-stone-400">•</span>}
            </span>
            <span className={s.done ? "text-stone-500" : "text-stone-900"}>
              {s.label}
              {s.detail && <span className="block text-xs text-stone-500">{s.detail}</span>}
              {!s.done && s.found != null && s.found > 0 && <span className="block text-xs text-stone-500">найдено замечаний: {s.found}</span>}
              {!s.done && s.chars != null && s.chars > 0 && s.found == null && <span className="block text-xs text-stone-500">написано знаков: {s.chars.toLocaleString("ru")}</span>}
            </span>
          </li>
        ))}
        {job.running && job.steps.length === 0 && <li className="text-stone-500">Подключаюсь…</li>}
      </ol>
      {job.error && <p className="mt-3 text-red-700">{job.error}</p>}
    </div>
  );
}
