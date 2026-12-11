"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DOC_TYPES } from "@/lib/drafts";
import { JobProgress, useJob } from "@/components/useJob";
import { KIND_LABEL, numberOutline, type OutlineItem, type OutlineKind } from "@/lib/outline";

type Outline = { title: string; items: OutlineItem[] };

const KIND_CLS: Record<OutlineKind, string> = {
  preamble: "bg-stone-100 text-stone-700",
  chapter: "bg-brand-100 text-brand-800",
  clause: "bg-white text-stone-700 border border-stone-200",
  annex: "bg-amber-100 text-amber-800",
};

export function NewDraftForm({ aiReady }: { aiReady: boolean }) {
  const router = useRouter();
  const job = useJob();
  const [form, setForm] = useState({ doc_type: "minister_order", title: "", brief: "", lex: true });
  const [outline, setOutline] = useState<Outline | null>(null);
  const set = (k: string, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));
  const numbered = useMemo(() => (outline ? numberOutline(outline.items) : []), [outline]);

  const patch = (i: number, p: Partial<OutlineItem>) =>
    setOutline((o) => (o ? { ...o, items: o.items.map((it, n) => (n === i ? { ...it, ...p } : it)) } : o));
  const move = (i: number, d: -1 | 1) =>
    setOutline((o) => {
      if (!o || i + d < 0 || i + d >= o.items.length) return o;
      const items = [...o.items];
      [items[i], items[i + d]] = [items[i + d], items[i]];
      return { ...o, items };
    });
  const remove = (i: number) => setOutline((o) => (o ? { ...o, items: o.items.filter((_, n) => n !== i) } : o));
  const add = (kind: OutlineKind, at?: number) =>
    setOutline((o) => {
      if (!o) return o;
      const item: OutlineItem = { kind, title: kind === "chapter" ? "Янги боб" : kind === "annex" ? "Илова" : "Янги банд", brief: "" };
      const items = [...o.items];
      items.splice(at === undefined ? items.length : at, 0, item);
      return { ...o, items };
    });

  async function makeOutline() {
    const r = await job.run<Outline>("outline", { doc_type: form.doc_type, brief: form.brief });
    if (r) setOutline(r);
  }
  async function create(opts: { blank?: boolean; withOutline?: boolean }) {
    const r = await job.run<{ id: number }>("create", { ...form, blank: !!opts.blank, outline: opts.withOutline ? outline : undefined });
    if (r) router.push(`/drafts/${r.id}`);
  }

  const canOutline = aiReady && form.brief.trim().length >= 10;

  return (
    <div className="mt-8 space-y-5">
      <label className="block">
        <span className="text-sm font-medium">Ҳужжат тури</span>
        <select value={form.doc_type} onChange={(e) => set("doc_type", e.target.value)} disabled={job.running} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm">
          {DOC_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="text-sm font-medium">Иш номи (ихтиёрий)</span>
        <input value={form.title} onChange={(e) => set("title", e.target.value)} disabled={job.running} className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm" />
      </label>
      <label className="block">
        <span className="text-sm font-medium">Ҳужжат нимага доир?</span>
        <textarea
          value={form.brief}
          onChange={(e) => set("brief", e.target.value)}
          disabled={job.running}
          rows={5}
          placeholder="Масалан: … тартиби тўғрисидаги низомни тасдиқлаш ва …-сон буйруқни ўз кучини йўқотган деб топиш"
          className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm"
        />
      </label>

      {!outline && (
        <>
          {aiReady && (
            <p className="rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-900">
              Узун ҳужжатда бўлимлар бир-бири билан боғланиши керак. Шунинг учун маслаҳатчи аввал <b>режа</b> тузади, сиз уни таҳрирлайсиз, кейин у бўлимма-бўлим ёзади:
              ҳар бир бўлим режани ва аввал ёзилганларни кўриб туради, рақамларни эса дастур ўзи қўяди.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={!canOutline || job.running} onClick={() => void makeOutline()} className="btn-primary rounded-xl px-6 py-2.5 text-sm font-medium text-white disabled:opacity-50">
              {job.running ? "Тайёрлаяпман…" : "Режа тузиш"}
            </button>
            <button type="button" disabled={job.running} onClick={() => void create({ blank: !aiReady })} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm transition-colors hover:bg-stone-100 disabled:opacity-50">
              {aiReady ? "Тез шакл (режасиз)" : "Яратиш"}
            </button>
          </div>
        </>
      )}

      {outline && (
        <section className="animate-fade-up rounded-2xl border border-brand-200 bg-white/95 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-medium">Ҳужжат режаси</h2>
            <span className="text-xs text-stone-500">{numbered.filter((n) => n.kind === "clause").length} та банд</span>
          </div>
          <p className="mt-1 text-xs text-stone-500">Номларни ва тавсифларни тузатинг, тартибини ўзгартиринг. Рақамлар автоматик қўйилади.</p>
          <label className="mt-3 block">
            <span className="text-xs text-stone-500">Ҳужжат номи</span>
            <input value={outline.title} onChange={(e) => setOutline({ ...outline, title: e.target.value })} className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm" />
          </label>
          <ol className="mt-3 space-y-2">
            {numbered.map((it, i) => (
              <li key={i} className={`animate-fade-up rounded-xl border p-2.5 ${it.kind === "chapter" ? "border-brand-200 bg-brand-50/60" : "border-stone-200 bg-white"}`} style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}>
                <div className="flex items-center gap-2">
                  <span className={`w-28 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] ${KIND_CLS[it.kind]}`}>
                    {it.kind === "clause" ? `${it.num}-банд` : it.kind === "preamble" ? "Муқаддима" : it.num}
                  </span>
                  <input value={it.title} onChange={(e) => patch(i, { title: e.target.value })} className="min-w-0 flex-1 rounded-lg border border-transparent px-2 py-1 text-sm font-medium hover:border-stone-300" />
                  <div className="flex shrink-0 gap-0.5 text-xs text-stone-500">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded px-1.5 py-1 hover:bg-stone-100 disabled:opacity-30" aria-label="Юқорига">↑</button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === numbered.length - 1} className="rounded px-1.5 py-1 hover:bg-stone-100 disabled:opacity-30" aria-label="Пастга">↓</button>
                    {it.kind !== "preamble" && <button type="button" onClick={() => remove(i)} className="rounded px-1.5 py-1 hover:bg-red-50 hover:text-red-700" aria-label="Ўчириш">✕</button>}
                  </div>
                </div>
                {(it.kind === "clause" || it.kind === "preamble") && (
                  <textarea value={it.brief} onChange={(e) => patch(i, { brief: e.target.value })} rows={2} placeholder="Бу бўлимда нима ёзилади…" className="mt-1.5 w-full rounded-lg border border-stone-200 bg-stone-50/60 px-2.5 py-1.5 text-xs" />
                )}
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <button type="button" onClick={() => add("clause")} className="rounded-full border border-stone-300 px-3 py-1 hover:bg-stone-100">+ банд</button>
            <button type="button" onClick={() => add("chapter")} className="rounded-full border border-stone-300 px-3 py-1 hover:bg-stone-100">+ боб</button>
            <button type="button" onClick={() => add("annex")} className="rounded-full border border-stone-300 px-3 py-1 hover:bg-stone-100">+ илова</button>
          </div>
          {aiReady && (
            <label className="mt-4 flex items-start gap-2 text-sm">
              <input type="checkbox" checked={form.lex} onChange={(e) => set("lex", e.target.checked)} disabled={job.running} className="mt-1" />
              <span>
                Муқаддима учун lex.uz дан ҳужжатларни излаш
                <span className="block text-xs text-stone-500">Фақат реквизит ва муқаддима бўлими учун (ҳуқуқий асос шу ерда). Бошқа бўлимлар инструментсиз ёзилади: арзонроқ.</span>
              </span>
            </label>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" disabled={job.running} onClick={() => void create({ withOutline: true })} className="btn-primary rounded-xl px-6 py-2.5 text-sm font-medium text-white disabled:opacity-60">
              {job.running ? "Ёзяпман…" : "Матнни ёзиш"}
            </button>
            <button type="button" disabled={job.running} onClick={() => setOutline(null)} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm hover:bg-stone-100 disabled:opacity-50">Режани қайта тузиш</button>
          </div>
        </section>
      )}

      <JobProgress job={job} title={outline ? "Маслаҳатчи бўлимларни ёзяпти" : "Маслаҳатчи режа тузяпти"} />
      {job.error && !job.running && (form.brief.trim() || outline) && (
        <button type="button" onClick={() => void create({ blank: true })} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm hover:bg-stone-100">
          Оддий шакл билан яратиш
        </button>
      )}
    </div>
  );
}
