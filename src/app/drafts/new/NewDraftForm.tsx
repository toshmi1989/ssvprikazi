"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DOC_TYPES } from "@/lib/drafts";
import { JobProgress, useJob } from "@/components/useJob";

export function NewDraftForm({ aiReady }: { aiReady: boolean }) {
  const router = useRouter();
  const job = useJob();
  const [form, setForm] = useState({ doc_type: "minister_order", title: "", brief: "", lex: true });
  const set = (k: string, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(blank = false) {
    const r = await job.run<{ id: number }>("create", { ...form, blank });
    if (r) router.push(`/drafts/${r.id}`);
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="mt-8 space-y-5">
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
      {aiReady && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={form.lex} onChange={(e) => set("lex", e.target.checked)} disabled={job.running} className="mt-1" />
          <span>
            lex.uz дан керакли ҳужжатларни излаш
            <span className="block text-xs text-stone-500">Узоқроқ ва қимматроқ, лекин маслаҳатчи ҳақиқий реквизитларни қўяди. Бўлмаса матнда «lex.uz да текширинг» белгилари қолади.</span>
          </span>
        </label>
      )}
      <div className="flex items-center gap-3">
        <button disabled={job.running} className="btn-primary rounded-xl px-6 py-2.5 text-sm font-medium text-white disabled:opacity-60">
          {job.running ? "Тайёрлаяпман…" : "Яратиш"}
        </button>
        {job.error && !job.running && form.brief.trim() && (
          <button type="button" onClick={() => void submit(true)} className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm hover:bg-stone-100">
            Оддий шакл билан яратиш
          </button>
        )}
      </div>
      <JobProgress job={job} title="Маслаҳатчи ҳужжат шаклини тайёрлаяпти" />
    </form>
  );
}
