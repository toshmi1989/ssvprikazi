"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { applyFinding, deleteDraft, rejectFinding, restoreVersion, saveDraft } from "../actions";
import { JobProgress, useJob } from "@/components/useJob";
import { Orb } from "@/components/Orb";
import { SEVERITY, docTypeLabel } from "@/lib/drafts";
import { labelAt, parseStructure } from "@/lib/structure";
import type { CoverageEntry } from "@/lib/ai";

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
  section_label: string | null;
};
export type VersionView = { id: number; label: string; at: string };
export type RefView = { id: number; raw: string; verdict: string; title: string | null; url: string | null; detail: string | null };

const VERDICT: Record<string, { label: string; cls: string }> = {
  in_force: { label: "Амалда", cls: "bg-emerald-100 text-emerald-800" },
  lost_force: { label: "Ўз кучини йўқотган", cls: "bg-red-100 text-red-800" },
  inactive: { label: "Амал қилмайди", cls: "bg-amber-100 text-amber-800" },
  not_found: { label: "Топилмади", cls: "bg-amber-100 text-amber-800" },
  ambiguous: { label: "Аниқ эмас", cls: "bg-amber-100 text-amber-800" },
  error: { label: "Текширув хатоси", cls: "bg-stone-200 text-stone-700" },
};

const SEV_BORDER: Record<string, string> = {
  critical: "border-l-red-500",
  major: "border-l-amber-500",
  minor: "border-l-sky-500",
  advice: "border-l-stone-400",
};

type Tab = "findings" | "refs" | "structure" | "mentor" | "versions";
type Source = { id: number; label: string; text: string; url: string | null };

export function Workspace(props: {
  draft: { id: number; title: string; doc_type: string; content: string };
  findings: FindingView[];
  reviewSummary: string | null;
  reviewMeta: string | null;
  versions: VersionView[];
  refs: RefView[];
  aiReady: boolean;
  autoCheck?: boolean;
  coverage?: CoverageEntry[];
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
  const [toast, setToast] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<number | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const first = useRef(true);
  const autoStarted = useRef(false);

  const say = (m: string) => {
    setToast(m);
    setTimeout(() => setToast((t) => (t === m ? null : t)), 2200);
  };

  // автосохранение
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setSaved("dirty");
    const t = setTimeout(async () => {
      setSaved("saving");
      try { await saveDraft(draft.id, title, content); setSaved("saved"); } catch { setSaved("dirty"); }
    }, 1200);
    return () => clearTimeout(t);
  }, [title, content, draft.id]);

  async function review(force = false) {
    setError(null);
    setTab("findings");
    const r = await job.run<{ reused: boolean }>("review", { id: draft.id, title, content, force });
    setReused(!!r?.reused);
    if (r) { setSaved("saved"); router.refresh(); }
  }

  // «Рецензия» с главной: проверка стартует сама
  useEffect(() => {
    if (props.autoCheck && props.aiReady && !autoStarted.current) {
      autoStarted.current = true;
      window.history.replaceState(null, "", `/drafts/${draft.id}`);
      void review();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function focusQuote(q: string | null) {
    const ta = taRef.current;
    if (!ta || !q) return;
    const i = content.indexOf(q);
    if (i < 0) { setError("Бу парча матнда энди йўқ."); return; }
    setError(null);
    ta.focus();
    ta.setSelectionRange(i, i + q.length);
    const line = content.slice(0, i).split("\n").length;
    ta.scrollTop = Math.max(0, (line - 4) * 24);
  }

  const pending = props.findings.filter((f) => f.status === "pending");
  const decided = props.findings.filter((f) => f.status !== "pending");
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const f of pending) c[f.severity] = (c[f.severity] ?? 0) + 1;
    return c;
  }, [pending]);
  const words = content.trim() ? content.trim().split(/\s+/).length : 0;
  const progress = props.findings.length ? Math.round((decided.length / props.findings.length) * 100) : 0;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_430px] gap-6">
      {toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 z-50 -translate-x-1/2 animate-pop rounded-full bg-stone-900 px-5 py-2 text-sm text-white shadow-lg">{toast}</div>
      )}

      <section className="min-w-0">
        <div className="flex items-center gap-3 mb-1">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="flex-1 min-w-0 bg-transparent text-2xl font-semibold tracking-tight outline-none border-b border-transparent focus:border-brand-300 transition-colors"
          />
          <span className="flex items-center gap-1.5 text-xs text-stone-500 shrink-0">
            <span className={`size-2 rounded-full transition-colors ${saved === "saved" ? "bg-emerald-500" : saved === "saving" ? "bg-amber-400 animate-pulse" : "bg-stone-300"}`} />
            {saved === "saved" ? "Сақланди" : saved === "saving" ? "Сақлаяпман…" : "Ўзгартирилди"}
          </span>
        </div>
        <div className="text-xs text-stone-500 mb-3">{docTypeLabel(draft.doc_type)}</div>
        <textarea
          ref={taRef}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          spellCheck={false}
          className="w-full h-[66vh] resize-y rounded-2xl border border-stone-200 bg-white p-6 text-[15px] leading-7 font-serif shadow-sm transition-shadow"
        />
        <div className="mt-1 text-right text-[11px] text-stone-400">{words} сўз · {content.length.toLocaleString("ru")} белги</div>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button
            disabled={busy || !props.aiReady}
            onClick={() => review()}
            className="btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium text-white disabled:opacity-60"
          >
            <Orb size={14} busy={busy} />
            {busy ? "Маслаҳатчи ишлаяпти…" : "Лойиҳани текшириш"}
          </button>
          <a href={`/drafts/${draft.id}/export`} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm transition-all hover:border-brand-300 hover:bg-brand-50">
            DOCX юклаб олиш
          </a>
          <button
            onClick={() => { if (confirm("Лойиҳани тарихи билан ўчирасизми?")) deleteDraft(draft.id); }}
            className="ml-auto text-xs text-stone-400 hover:text-red-700 transition-colors"
          >
            Ўчириш
          </button>
        </div>
        {!props.aiReady && (
          <p className="mt-2 text-sm text-amber-700">Сунъий ақл уланмаган: текшириш учун Созламаларда калитни киритинг.</p>
        )}
        {error && <p className="mt-2 text-sm text-red-700 animate-pop">{error}</p>}
        {reused && !busy && (
          <p className="mt-2 text-sm text-stone-600 animate-fade-in">
            Лойиҳа ва созламалар ўтган текширувдагидек, шунинг учун аввалги натижа кўрсатилди.{" "}
            <button className="underline text-brand-700" onClick={() => { setReused(false); void review(true); }}>
              Барибир қайта текшириш
            </button>
          </p>
        )}
      </section>

      <aside className="min-w-0">
        <div className="flex gap-0.5 mb-4 border-b border-stone-200 overflow-x-auto">
          {([
            ["findings", `Изоҳлар${pending.length ? ` (${pending.length})` : ""}`],
            ["refs", `Ҳаволалар${props.refs.some((r) => r.verdict !== "in_force") ? " ⚠" : ""}`],
            ["structure", "Тузилма"],
            ["mentor", "Маслаҳатчи"],
            ["versions", "Версиялар"],
          ] as [Tab, string][]).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`whitespace-nowrap px-2.5 py-2 text-[13px] -mb-px border-b-2 transition-all ${tab === k ? "border-brand-600 font-medium text-brand-800" : "border-transparent text-stone-500 hover:text-stone-800"}`}
            >
              {l}
            </button>
          ))}
        </div>

        {tab !== "mentor" && tab !== "versions" && (
          <div className="mb-3"><JobProgress job={job} title="Маслаҳатчи ишлаяпти" /></div>
        )}

        {tab === "findings" && (
          <div className="space-y-3">
            {props.reviewSummary && (
              <div className="animate-fade-up rounded-2xl border border-brand-200 bg-brand-50/70 p-4 text-sm">
                <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-brand-700"><Orb size={14} /> Маслаҳатчи хулосаси</div>
                <div className="mt-2 whitespace-pre-line leading-6">{props.reviewSummary}</div>
                <div className="mt-2 text-xs text-stone-400">{props.reviewMeta}</div>
                {props.findings.length > 0 && (
                  <div className="mt-3">
                    <div className="flex flex-wrap gap-1.5">
                      {(["critical", "major", "minor", "advice"] as const).map((k) => counts[k] ? <span key={k} className={`rounded-full px-2 py-0.5 text-xs ${SEVERITY[k].cls}`}>{SEVERITY[k].label}: {counts[k]}</span> : null)}
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white">
                      <div className="h-full rounded-full bg-brand-500 transition-all duration-700" style={{ width: `${progress}%` }} />
                    </div>
                    <div className="mt-1 text-[11px] text-stone-500">Ҳал қилинди: {decided.length} / {props.findings.length}</div>
                  </div>
                )}
              </div>
            )}
            {props.findings.length === 0 && !props.reviewSummary && !busy && (
              <div className="rounded-2xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500">
                <Orb size={36} className="animate-float mb-3" />
                <div>Ҳали текширув бўлмаган.</div>
                <div>«Лойиҳани текшириш» тугмасини босинг.</div>
              </div>
            )}
            {pending.length === 0 && props.findings.length > 0 && (
              <div className="animate-pop rounded-2xl bg-emerald-50 p-4 text-center text-sm text-emerald-800">Барча изоҳлар ҳал қилинди. Яхши иш! ✓</div>
            )}
            {pending.map((f, i) => (
              <FindingCard
                key={f.id}
                f={f}
                index={i}
                leaving={leaving === f.id}
                onFocus={() => focusQuote(f.quote)}
                onApply={async (text) => {
                  const r = await applyFinding(draft.id, f.id, content, text);
                  if ("error" in r && r.error) setError(r.error);
                  else if ("content" in r) {
                    setError(null);
                    setLeaving(f.id);
                    say("Тузатиш матнга киритилди");
                    setTimeout(() => { setContent(r.content as string); setSaved("saved"); setLeaving(null); router.refresh(); }, 380);
                  }
                }}
                onReject={async () => {
                  setLeaving(f.id);
                  await rejectFinding(draft.id, f.id);
                  say(f.suggestion === null ? "Эътиборга олинди" : "Рад этилди");
                  setTimeout(() => { setLeaving(null); router.refresh(); }, 380);
                }}
              />
            ))}
            {decided.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-stone-500 hover:text-stone-800">Ҳал қилинганлар: {decided.length}</summary>
                <ul className="mt-2 space-y-2">
                  {decided.map((f) => (
                    <li key={f.id} className="rounded-xl border border-stone-200 bg-white/80 p-3">
                      <div className="text-xs text-stone-500">
                        {f.status === "rejected" ? "Рад этилган" : f.status === "edited" ? "Сизнинг таҳрирингиз билан қабул қилинган" : "Қабул қилинган"}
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
              Маслаҳатчи лойиҳадаги бошқа ҳужжатларга ҳаволаларни топади, уларни эса дастур lex.uz да текширади: ҳужжат борми ва амалдами.
            </p>
            <button
              disabled={busy || !props.aiReady}
              onClick={async () => {
                setError(null);
                const r = await job.run<{ count: number }>("refs", { id: draft.id, title, content });
                if (r) router.refresh();
              }}
              className="btn-primary rounded-xl px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
            >
              {busy ? "lex.uz да текширяпман…" : "Ҳаволаларни lex.uz да текшириш"}
            </button>
            {props.refs.length === 0 && !busy && <p className="text-sm text-stone-500">Ҳозирча текширилган ҳаволалар йўқ.</p>}
            {props.refs.map((r, i) => {
              const v = VERDICT[r.verdict] ?? VERDICT.error;
              return (
                <article key={r.id} style={{ animationDelay: `${i * 60}ms` }} className="animate-fade-up rounded-2xl border border-stone-200 bg-white/90 p-4 text-sm">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${v.cls}`}>{v.label}</span>
                  <div className="mt-2 text-xs rounded-lg bg-stone-50 border border-stone-200 px-2 py-1">«{r.raw}»</div>
                  {r.title && <div className="mt-2 font-medium">{r.title}</div>}
                  {r.detail && <div className="mt-1 text-stone-600">{r.detail}</div>}
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-brand-700 underline">lex.uz да очиш ↗</a>
                  ) : (
                    <a href={`https://lex.uz/ru/search/nat?query=${encodeURIComponent(r.raw.slice(0, 100))}`} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-brand-700 underline">lex.uz да ўзингиз излаш ↗</a>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {tab === "structure" && (
          <StructurePanel
            content={content}
            pending={pending}
            coverage={props.coverage ?? []}
            busy={busy}
            aiReady={props.aiReady}
            onJump={(a, b) => {
              const ta = taRef.current;
              if (!ta) return;
              ta.focus();
              ta.setSelectionRange(a, b);
              ta.scrollTop = Math.max(0, (content.slice(0, a).split("\n").length - 4) * 24);
            }}
            onRegen={async (sectionId, note) => {
              setError(null);
              const r = await job.run<{ content: string; label: string }>("regen", { id: draft.id, title, content, section_id: sectionId, note });
              if (r) { setContent(r.content); setSaved("saved"); say(`${r.label} қайта ёзилди`); router.refresh(); }
            }}
          />
        )}

        {tab === "mentor" && <Mentor draftId={draft.id} content={content} aiReady={props.aiReady} />}

        {tab === "versions" && (
          <ul className="space-y-2">
            {props.versions.map((v, i) => (
              <li key={v.id} style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }} className="animate-fade-up flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white/90 p-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate">{v.label}</div>
                  <div className="text-xs text-stone-500">{v.at}</div>
                </div>
                <button
                  className="text-xs underline text-brand-700 shrink-0"
                  onClick={async () => {
                    if (!confirm("Шу версияга қайтасизми? Ҳозирги матн тарихда қолади.")) return;
                    const r = await restoreVersion(draft.id, v.id, content);
                    if ("content" in r) { setContent(r.content as string); say("Версия тикланди"); router.refresh(); }
                  }}
                >
                  қайтариш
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
  index: number;
  leaving: boolean;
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
    <article
      style={{ animationDelay: `${Math.min(props.index, 8) * 70}ms` }}
      className={`${props.leaving ? "animate-leave" : "animate-slide-in"} overflow-hidden rounded-2xl border border-stone-200 border-l-4 ${SEV_BORDER[f.severity] ?? ""} bg-white/95 p-4 text-sm shadow-sm transition-shadow hover:shadow-md`}
    >
      <div className="flex items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-xs ${sev.cls}`}>{sev.label}</span>
        {f.basis === "norm" ? (
          <span className="text-xs text-emerald-700">меъёрга таянади</span>
        ) : f.basis === "code" ? (
          <span className="text-xs text-emerald-700">дастур текширди</span>
        ) : f.basis === "lex" ? (
          <span className="text-xs text-emerald-700">lex.uz да текширилган</span>
        ) : (
          <span className="text-xs text-stone-500">фикр, меъёр эмас</span>
        )}
      </div>
      {f.section_label && <div className="mt-2 inline-block rounded-md bg-stone-100 px-2 py-0.5 text-[11px] text-stone-600">{f.section_label}</div>}
      <div className="mt-1.5 font-medium leading-6">{f.problem}</div>
      {f.quote && (
        <button onClick={props.onFocus} className="mt-2 block w-full text-left rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs transition-colors hover:bg-amber-100">
          «{f.quote}»
          <span className="block text-[10px] text-amber-700 mt-1">матнда кўрсатиш ↗</span>
        </button>
      )}
      {f.explanation && <p className="mt-2 leading-6 text-stone-600">{f.explanation}</p>}
      {f.norm?.url && !f.norm_quote && (
        <a href={f.norm.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-brand-700 underline">ҳужжатни lex.uz да очиш ↗</a>
      )}
      {f.norm && f.norm_quote && (
        <blockquote className="mt-2 border-l-2 border-emerald-600 pl-3 text-xs text-stone-600">
          «{f.norm_quote}»
          <div className="mt-1 text-stone-500">
            {f.norm.label}{" "}
            {f.norm.url && <a href={f.norm.url} target="_blank" rel="noreferrer" className="text-brand-700 underline">lex.uz ↗</a>}
          </div>
        </blockquote>
      )}
      {f.suggestion !== null && (
        <label className="block mt-3">
          <span className="text-xs text-stone-500">{f.quote ? "Алмаштириладиган матн" : "Лойиҳа охирига қўшилади"} (таҳрирлаш мумкин):</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={Math.min(8, Math.max(2, Math.ceil(text.length / 48)))}
            className="mt-1 w-full rounded-xl border border-stone-300 px-2.5 py-2 text-sm font-serif"
          />
        </label>
      )}
      <div className="mt-3 flex gap-2">
        {f.suggestion !== null && (
          <button
            disabled={pending || !text.trim()}
            onClick={() => start(() => props.onApply(text))}
            className="btn-primary rounded-lg px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
          >
            {changed ? "Ўз таҳриримни қўллаш" : "Қабул қилиш"}
          </button>
        )}
        <button
          disabled={pending}
          onClick={() => start(() => props.onReject())}
          className="rounded-lg border border-stone-300 px-3.5 py-1.5 text-xs transition-colors hover:bg-stone-100"
        >
          {f.suggestion === null ? "Эътиборга олинди" : "Рад этиш"}
        </button>
      </div>
    </article>
  );
}

/** Текст ответа: метки [C123] превращаются в нумерованные ссылки на источники. */
function Answer({ text, sources }: { text: string; sources: Source[] }) {
  const order = sources.map((s) => s.id);
  const parts = text.split(/(\[C\d+\])/g);
  return (
    <div className="whitespace-pre-line leading-6">
      {parts.map((p, i) => {
        const m = p.match(/^\[C(\d+)\]$/);
        if (!m) return <Fragment key={i}>{p}</Fragment>;
        const n = order.indexOf(Number(m[1]));
        if (n < 0) return null;
        return (
          <a key={i} href={`#src-${m[1]}`} className="mx-0.5 inline-flex size-4 -translate-y-1 items-center justify-center rounded-full bg-brand-100 text-[10px] font-medium text-brand-800 no-underline transition-colors hover:bg-brand-200">
            {n + 1}
          </a>
        );
      })}
    </div>
  );
}

function Mentor(props: { draftId: number; content: string; aiReady: boolean }) {
  const [q, setQ] = useState("");
  const [lex, setLex] = useState(false);
  const [log, setLog] = useState<{ q: string; a: string; sources: Source[] }[]>([]);
  const job = useJob();
  const busy = job.running;

  const ideas = ["Бу ҳужжатда нималар мажбурий бўлиши керак?", "Муқаддимани қандай яхшироқ ёзиш мумкин?", "Яна нималарни илова қилиш керак?"];

  async function ask(question: string) {
    if (!question.trim()) return;
    const history = [...log].reverse().slice(-3).map((m) => ({ q: m.q, a: m.a }));
    const r = await job.run<{ answer: string; sources: Source[] }>("mentor", { id: props.draftId, content: props.content, question, lex, history });
    if (r) { setLog((l) => [{ q: question, a: r.answer, sources: r.sources }, ...l]); setQ(""); job.reset(); }
  }

  return (
    <div className="space-y-3">
      {!props.aiReady && <p className="text-sm text-amber-700">Созламаларда сунъий ақлни уланг.</p>}
      <div className="flex flex-wrap gap-2">
        {ideas.map((i) => (
          <button key={i} disabled={busy || !props.aiReady} onClick={() => ask(i)} className="rounded-full border border-stone-300 bg-white px-3 py-1 text-xs transition-all hover:border-brand-400 hover:bg-brand-50 disabled:opacity-50">
            {i}
          </button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void ask(q); }} className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Маслаҳатчига савол беринг…" className="flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm" />
        <button disabled={busy || !props.aiReady} className="btn-primary rounded-xl px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
          {busy ? "…" : "Сўраш"}
        </button>
      </form>
      <label className="flex items-start gap-2 text-xs text-stone-600">
        <input type="checkbox" checked={lex} onChange={(e) => setLex(e.target.checked)} className="mt-0.5" />
        <span>lex.uz дан излаш <span className="text-stone-400">(ҳужжат ҳолатини текшириш ёки топиш керак бўлса; узоқроқ ва қимматроқ)</span></span>
      </label>
      <JobProgress job={job} title="Маслаҳатчи ўйлаяпти" />
      {log.map((m, i) => (
        <div key={i} className="animate-fade-up space-y-2">
          <div className="ml-8 rounded-2xl rounded-tr-sm bg-brand-600 px-4 py-2 text-sm text-white">{m.q}</div>
          <div className="flex gap-2">
            <Orb size={26} className="mt-1" />
            <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-stone-200 bg-white/95 p-4 text-sm">
              <Answer text={m.a} sources={m.sources} />
              {m.sources.length > 0 && (
                <ul className="mt-3 space-y-2 border-t border-stone-100 pt-3">
                  {m.sources.map((s, n) => (
                    <li key={s.id} id={`src-${s.id}`} className="text-xs text-stone-600 scroll-mt-24 target:rounded-lg target:bg-amber-50 target:p-2">
                      <span className="mr-1 inline-flex size-4 items-center justify-center rounded-full bg-brand-100 text-[10px] text-brand-800">{n + 1}</span>
                      {s.label}
                      {s.url && <> · <a href={s.url} target="_blank" rel="noreferrer" className="text-brand-700 underline">lex.uz</a></>}
                      <div className="mt-0.5 text-stone-500">«{s.text.slice(0, 220)}{s.text.length > 220 ? "…" : ""}»</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Дерево разделов проекта: где что лежит, где замечания, что и по каким нормам проверено. */
function StructurePanel(props: {
  content: string;
  pending: FindingView[];
  coverage: CoverageEntry[];
  busy: boolean;
  aiReady: boolean;
  onJump: (a: number, b: number) => void;
  onRegen: (sectionId: string, note: string) => Promise<void>;
}) {
  const st = useMemo(() => parseStructure(props.content), [props.content]);
  const cov = useMemo(() => new Map(props.coverage.map((c) => [c.id, c])), [props.coverage]);
  const [openRegen, setOpenRegen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const bodies = st.sections.filter((x) => x.kind !== "chapter");
  const checked = bodies.filter((x) => (cov.get(x.id)?.norms ?? 0) > 0).length;
  const noNorm = props.coverage.filter((c) => c.norms === 0 || c.best < 0.08);

  if (st.sections.length === 0) {
    return <p className="text-sm text-stone-500">Матнда бобларни, бандларни ёки иловаларни аниқлаб бўлмади. Бандлар «1.», «2.» кўринишида, бобларни «1-боб.» деб ёзинг.</p>;
  }
  return (
    <div className="space-y-3 text-sm">
      <div className="rounded-xl border border-stone-200 bg-white/90 p-3 text-xs text-stone-600">
        <div className="font-medium text-stone-800">{bodies.length} та бўлим · {st.placeholders.length} та тўлдирилмаган жой · {props.pending.length} та очиқ изоҳ</div>
        {props.coverage.length > 0 ? (
          <div className="mt-1">Охирги текширувда {checked}/{props.coverage.length} бўлим учун базадан таянч меъёр топилди.</div>
        ) : (
          <div className="mt-1">Ҳали ИИ текшируви бўлмаган: «Лойиҳани текшириш» босилгач ҳар бир бўлим қайси меъёр билан солиштирилгани шу ерда кўринади.</div>
        )}
        {noNorm.length > 0 && <div className="mt-1 text-amber-700">Яқин меъёр топилмаган бўлимлар: {noNorm.map((c) => c.label).slice(0, 8).join(", ")}{noNorm.length > 8 ? "…" : ""}. Улар фақат умумий қоидалар бўйича текширилган.</div>}
      </div>
      <ul className="space-y-1">
        {st.sections.map((sec, i) => {
          const label = labelAt(st, sec.start);
          const open = props.pending.filter((f) => f.section_label === label).length;
          const c = cov.get(sec.id);
          const isChapter = sec.kind === "chapter";
          return (
            <li key={sec.id + i} className={`${isChapter ? "mt-2" : "ml-3"} rounded-lg border ${isChapter ? "border-brand-200 bg-brand-50/70" : "border-stone-200 bg-white/90"} transition-colors hover:border-brand-300`}>
              <div className="flex items-center gap-2 px-2.5 py-1.5">
                <button type="button" onClick={() => props.onJump(sec.start, Math.min(sec.end, sec.start + (sec.kind === "clause" ? 60 : 120)))} className="min-w-0 flex-1 text-left">
                  <span className="font-medium">{isChapter || sec.kind === "annex" ? sec.label : sec.label.split(", ").pop()}</span>
                  {sec.title && <span className="text-stone-500"> · {sec.title}</span>}
                </button>
                {open > 0 && <span className="shrink-0 rounded-full bg-amber-100 px-1.5 text-[11px] text-amber-800">{open}</span>}
                {c && !isChapter && (
                  <span title={c.sources.join(", ") || "яқин меъёр топилмади"} className={`shrink-0 rounded-full px-1.5 text-[11px] ${c.norms > 0 && c.best >= 0.08 ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-500"}`}>
                    {c.norms > 0 && c.best >= 0.08 ? `${c.norms} меъёр` : "таянч йўқ"}
                  </span>
                )}
                {!isChapter && props.aiReady && (
                  <button type="button" disabled={props.busy} onClick={() => { setOpenRegen(openRegen === sec.id ? null : sec.id); setNote(""); }} className="shrink-0 text-[11px] text-brand-700 underline disabled:opacity-40">қайта ёзиш</button>
                )}
              </div>
              {openRegen === sec.id && (
                <div className="animate-fade-up border-t border-stone-100 px-2.5 py-2">
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Нимани ўзгартириш керак? (ихтиёрий)" className="w-full rounded-lg border border-stone-300 px-2 py-1 text-xs" />
                  <button type="button" disabled={props.busy} onClick={() => { setOpenRegen(null); void props.onRegen(sec.id, note); }} className="btn-primary mt-1.5 rounded-lg px-3 py-1 text-xs font-medium text-white disabled:opacity-50">Қайта ёзиш</button>
                  <span className="ml-2 text-[11px] text-stone-500">Фақат шу бўлим, қолгани ўзгармайди. Эски матн версиялар тарихида қолади.</span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
