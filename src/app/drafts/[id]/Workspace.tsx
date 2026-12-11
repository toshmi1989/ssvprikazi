"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { applyFinding, deleteDraft, rejectFinding, restoreVersion, saveDraft } from "../actions";
import { JobProgress, useJob } from "@/components/useJob";
import { SEVERITY, docTypeLabel } from "@/lib/drafts";

export type FindingView = {
  id: number;
  severity: keyof typeof SEVERITY;
  quote: string | null;
  problem: string;
  suggestion: string | null;
  explanation: string | null;
  basis: string;
  norm_quote: string | null;
  status: string;
  final_text: string | null;
  norm: { label: string; url: string | null } | null;
};
export type VersionView = { id: number; label: string; at: string };
export type RefView = { id: number; raw: string; verdict: string; title: string | null; url: string | null; detail: string | null };

const VERDICT: Record<string, { label: string; cls: string }> = {
  in_force: { label: "Действует", cls: "bg-emerald-100 text-emerald-800" },
  lost_force: { label: "Утратил силу", cls: "bg-red-100 text-red-800" },
  inactive: { label: "Не действует", cls: "bg-amber-100 text-amber-800" },
  not_found: { label: "Не найден", cls: "bg-amber-100 text-amber-800" },
  ambiguous: { label: "Неоднозначно", cls: "bg-amber-100 text-amber-800" },
  error: { label: "Ошибка проверки", cls: "bg-stone-200 text-stone-700" },
};

type Tab = "findings" | "refs" | "mentor" | "versions";
type Source = { id: number; label: string; text: string; url: string | null };

export function Workspace(props: {
  draft: { id: number; title: string; doc_type: string; content: string };
  findings: FindingView[];
  reviewSummary: string | null;
  reviewMeta: string | null;
  versions: VersionView[];
  refs: RefView[];
  aiReady: boolean;
}) {
  const { draft } = props;
  const router = useRouter();
  const [title, setTitle] = useState(draft.title);
  const [content, setContent] = useState(draft.content);
  const [saved, setSaved] = useState<"saved" | "dirty" | "saving">("saved");
  const [tab, setTab] = useState<Tab>("findings");
  const job = useJob();
  const busy = job.running;
  const [error, setError] = useState<string | null>(null);
  const [reused, setReused] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const first = useRef(true);

  // автосохранение
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setSaved("dirty");
    const t = setTimeout(async () => {
      setSaved("saving");
      await saveDraft(draft.id, title, content);
      setSaved("saved");
    }, 1200);
    return () => clearTimeout(t);
  }, [title, content, draft.id]);

  function focusQuote(q: string | null) {
    const ta = taRef.current;
    if (!ta || !q) return;
    const i = content.indexOf(q);
    if (i < 0) { setError("Этого фрагмента уже нет в тексте."); return; }
    setError(null);
    ta.focus();
    ta.setSelectionRange(i, i + q.length);
    const line = content.slice(0, i).split("\n").length;
    ta.scrollTop = Math.max(0, (line - 4) * 24);
  }

  const pending = props.findings.filter((f) => f.status === "pending");
  const decided = props.findings.filter((f) => f.status !== "pending");

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_420px] gap-6 -mx-4">
      <section className="min-w-0">
        <div className="flex items-center gap-3 mb-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="flex-1 min-w-0 bg-transparent text-xl font-semibold tracking-tight outline-none border-b border-transparent focus:border-stone-300"
          />
          <span className="text-xs text-stone-500 shrink-0">
            {saved === "saved" ? "Сохранено" : saved === "saving" ? "Сохраняю…" : "Изменено"}
          </span>
        </div>
        <div className="text-xs text-stone-500 mb-3">{docTypeLabel(draft.doc_type)}</div>
        <textarea
          ref={taRef}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          spellCheck={false}
          className="w-full h-[68vh] resize-y rounded-xl border border-stone-200 bg-white p-5 text-[15px] leading-6 font-serif focus:outline-none focus:ring-2 focus:ring-stone-300"
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            disabled={busy || !props.aiReady}
            onClick={async () => {
              setError(null);
              setTab("findings");
              const r = await job.run<{ reused: boolean }>("review", { id: draft.id, title, content, force: false });
              setReused(!!r?.reused);
              if (r) { setSaved("saved"); router.refresh(); }
            }}
            className="rounded-lg bg-stone-900 px-4 py-2 text-sm text-white hover:bg-stone-700 disabled:opacity-50"
          >
            {busy ? "Наставник работает…" : "Проверить проект"}
          </button>
          <a href={`/drafts/${draft.id}/export`} className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm hover:bg-stone-100">
            Скачать DOCX
          </a>
          <button
            onClick={() => { if (confirm("Удалить проект вместе с историей?")) deleteDraft(draft.id); }}
            className="ml-auto text-xs text-stone-400 hover:text-red-700"
          >
            Удалить
          </button>
        </div>
        {!props.aiReady && (
          <p className="mt-2 text-sm text-amber-700">ИИ не подключён: добавьте ключ в «Настройках», чтобы проверять проект.</p>
        )}
        {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
        {reused && !busy && (
          <p className="mt-2 text-sm text-stone-600">
            Проект и настройки те же, что при прошлой проверке, поэтому показан прежний результат.{" "}
            <button
              className="underline"
              onClick={async () => {
                setReused(false);
                const r = await job.run("review", { id: draft.id, title, content, force: true });
                if (r) router.refresh();
              }}
            >
              Проверить заново всё равно
            </button>
          </p>
        )}
      </section>

      <aside className="min-w-0">
        <div className="flex gap-1 mb-4 border-b border-stone-200">
          {([
            ["findings", `Замечания${pending.length ? ` (${pending.length})` : ""}`],
            ["refs", `Ссылки${props.refs.some((r) => r.verdict !== "in_force") ? " ⚠" : ""}`],
            ["mentor", "Наставник"],
            ["versions", "Версии"],
          ] as [Tab, string][]).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`px-3 py-2 text-sm -mb-px border-b-2 ${tab === k ? "border-stone-900 font-medium" : "border-transparent text-stone-500 hover:text-stone-800"}`}
            >
              {l}
            </button>
          ))}
        </div>

        {tab !== "mentor" && tab !== "versions" && (
          <div className="mb-3"><JobProgress job={job} title="Наставник работает" /></div>
        )}

        {tab === "findings" && (
          <div className="space-y-3">
            {props.reviewSummary && (
              <div className="rounded-xl bg-white border border-stone-200 p-4 text-sm">
                <div className="whitespace-pre-line">{props.reviewSummary}</div>
                <div className="mt-2 text-xs text-stone-400">{props.reviewMeta}</div>
              </div>
            )}
            {props.findings.length === 0 && !props.reviewSummary && (
              <p className="text-sm text-stone-500">Проверок ещё не было. Нажмите «Проверить проект».</p>
            )}
            {pending.map((f) => (
              <FindingCard
                key={f.id}
                f={f}
                onFocus={() => focusQuote(f.quote)}
                onApply={async (text) => {
                  const r = await applyFinding(draft.id, f.id, content, text);
                  if ("error" in r && r.error) setError(r.error);
                  else if ("content" in r) { setError(null); setContent(r.content as string); setSaved("saved"); router.refresh(); }
                }}
                onReject={async () => { await rejectFinding(draft.id, f.id); router.refresh(); }}
              />
            ))}
            {decided.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-stone-500">Решено: {decided.length}</summary>
                <ul className="mt-2 space-y-2">
                  {decided.map((f) => (
                    <li key={f.id} className="rounded-lg border border-stone-200 bg-white p-3">
                      <div className="text-xs text-stone-500">
                        {f.status === "rejected" ? "Отклонено" : f.status === "edited" ? "Принято с вашей правкой" : "Принято"}
                      </div>
                      <div>{f.problem}</div>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {tab === "refs" && (
          <div className="space-y-3">
            <p className="text-sm text-stone-600">
              Наставник найдёт в проекте ссылки на другие акты, а проверит их программа по lex.uz: существует ли акт и действует ли он.
            </p>
            <button
              disabled={busy || !props.aiReady}
              onClick={async () => {
                setError(null);
                const r = await job.run<{ count: number }>("refs", { id: draft.id, title, content });
                if (r) router.refresh();
              }}
              className="rounded-lg bg-stone-900 px-3 py-2 text-sm text-white disabled:opacity-50"
            >
              {busy ? "Проверяю на lex.uz…" : "Проверить ссылки на lex.uz"}
            </button>
            {props.refs.map((r) => {
              const v = VERDICT[r.verdict] ?? VERDICT.error;
              return (
                <article key={r.id} className="rounded-xl border border-stone-200 bg-white p-4 text-sm">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${v.cls}`}>{v.label}</span>
                  <div className="mt-2 text-xs rounded-md bg-stone-50 border border-stone-200 px-2 py-1">«{r.raw}»</div>
                  {r.title && <div className="mt-2 font-medium">{r.title}</div>}
                  {r.detail && <div className="mt-1 text-stone-600">{r.detail}</div>}
                  {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-sky-700 underline">открыть на lex.uz</a>}
                </article>
              );
            })}
          </div>
        )}

        {tab === "mentor" && <Mentor draftId={draft.id} content={content} aiReady={props.aiReady} />}

        {tab === "versions" && (
          <ul className="space-y-2">
            {props.versions.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 rounded-lg border border-stone-200 bg-white p-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate">{v.label}</div>
                  <div className="text-xs text-stone-500">{v.at}</div>
                </div>
                <button
                  className="text-xs underline text-stone-600 shrink-0"
                  onClick={async () => {
                    if (!confirm("Вернуть эту версию? Текущая сохранится в истории.")) return;
                    const r = await restoreVersion(draft.id, v.id, content);
                    if ("content" in r) { setContent(r.content as string); router.refresh(); }
                  }}
                >
                  вернуть
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}

function FindingCard(props: {
  f: FindingView;
  onFocus: () => void;
  onApply: (text: string) => Promise<void>;
  onReject: () => Promise<void>;
}) {
  const { f } = props;
  const [text, setText] = useState(f.suggestion ?? "");
  const [pending, start] = useTransition();
  const sev = SEVERITY[f.severity] ?? SEVERITY.advice;
  const changed = text.trim() !== (f.suggestion ?? "").trim();

  return (
    <article className="rounded-xl border border-stone-200 bg-white p-4 text-sm">
      <div className="flex items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-xs ${sev.cls}`}>{sev.label}</span>
        {f.basis === "norm" ? (
          <span className="text-xs text-emerald-700">есть опора в норме</span>
        ) : f.basis === "lex" ? (
          <span className="text-xs text-emerald-700">проверено по lex.uz</span>
        ) : (
          <span className="text-xs text-stone-500">мнение, не норма</span>
        )}
      </div>
      <div className="mt-2 font-medium">{f.problem}</div>
      {f.quote && (
        <button onClick={props.onFocus} className="mt-2 block w-full text-left rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-xs hover:bg-amber-100">
          «{f.quote}»
          <span className="block text-[10px] text-amber-700 mt-1">показать в тексте</span>
        </button>
      )}
      {f.explanation && <p className="mt-2 text-stone-600">{f.explanation}</p>}
      {f.basis === "lex" && f.norm?.url && (
        <a href={f.norm.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-sky-700 underline">открыть акт на lex.uz</a>
      )}
      {f.norm && f.norm_quote && (
        <blockquote className="mt-2 border-l-2 border-emerald-600 pl-3 text-xs text-stone-600">
          «{f.norm_quote}»
          <div className="mt-1 text-stone-500">
            {f.norm.label}{" "}
            {f.norm.url && (
              <a href={f.norm.url} target="_blank" rel="noreferrer" className="text-sky-700 underline">lex.uz</a>
            )}
          </div>
        </blockquote>
      )}
      {f.suggestion !== null && (
        <label className="block mt-3">
          <span className="text-xs text-stone-500">{f.quote ? "Заменить на" : "Добавить в конец проекта"} (можно править):</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={Math.min(8, Math.max(2, Math.ceil(text.length / 48)))}
            className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5 text-sm font-serif"
          />
        </label>
      )}
      <div className="mt-3 flex gap-2">
        {f.suggestion !== null && (
          <button
            disabled={pending || !text.trim()}
            onClick={() => start(() => props.onApply(text))}
            className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs text-white hover:bg-stone-700 disabled:opacity-50"
          >
            {changed ? "Применить мою правку" : "Принять"}
          </button>
        )}
        <button
          disabled={pending}
          onClick={() => start(() => props.onReject())}
          className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs hover:bg-stone-100"
        >
          {f.suggestion === null ? "Принято к сведению" : "Отклонить"}
        </button>
      </div>
    </article>
  );
}

function Mentor(props: { draftId: number; content: string; aiReady: boolean }) {
  const [q, setQ] = useState("");
  const [log, setLog] = useState<{ q: string; a: string; sources: Source[] }[]>([]);
  const job = useJob();
  const busy = job.running;

  const ideas = ["Что обязательно должно быть в этом документе?", "Как лучше сформулировать преамбулу?", "Что ещё нужно приложить?"];

  async function ask(question: string) {
    if (!question.trim()) return;
    const r = await job.run<{ answer: string; sources: Source[] }>("mentor", { id: props.draftId, content: props.content, question });
    if (r) { setLog((l) => [{ q: question, a: r.answer, sources: r.sources }, ...l]); setQ(""); job.reset(); }
  }

  return (
    <div className="space-y-3">
      {!props.aiReady && <p className="text-sm text-amber-700">Подключите ИИ в настройках.</p>}
      <div className="flex flex-wrap gap-2">
        {ideas.map((i) => (
          <button key={i} disabled={busy || !props.aiReady} onClick={() => ask(i)} className="rounded-full border border-stone-300 bg-white px-3 py-1 text-xs hover:bg-stone-100 disabled:opacity-50">
            {i}
          </button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Спросите наставника…" className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
        <button disabled={busy || !props.aiReady} className="rounded-lg bg-stone-900 px-3 py-2 text-sm text-white disabled:opacity-50">
          {busy ? "…" : "Спросить"}
        </button>
      </form>
      <JobProgress job={job} title="Наставник думает" />
      {log.map((m, i) => (
        <div key={i} className="rounded-xl border border-stone-200 bg-white p-4 text-sm">
          <div className="text-xs text-stone-500">{m.q}</div>
          <div className="mt-2 whitespace-pre-line">{m.a}</div>
          {m.sources.length > 0 && (
            <ul className="mt-3 space-y-2 border-t border-stone-100 pt-3">
              {m.sources.map((s) => (
                <li key={s.id} className="text-xs text-stone-600">
                  <span className="text-stone-400">[C{s.id}]</span> {s.label}
                  {s.url && <> · <a href={s.url} target="_blank" rel="noreferrer" className="text-sky-700 underline">lex.uz</a></>}
                  <div className="mt-0.5 text-stone-500">«{s.text.slice(0, 220)}{s.text.length > 220 ? "…" : ""}»</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
