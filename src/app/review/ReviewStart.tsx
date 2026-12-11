"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DOC_TYPES } from "@/lib/drafts";
import { importDraft } from "@/app/drafts/actions";

export function ReviewStart({ aiReady }: { aiReady: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [drag, setDrag] = useState(false);

  function submit(fd: FormData) {
    setError(null);
    start(async () => {
      const r = await importDraft(fd);
      if ("error" in r) setError(r.error);
      else router.push(`/drafts/${r.id}?check=1`);
    });
  }

  return (
    <form action={submit} className="mt-8 space-y-5">
      <label className="block">
        <span className="text-sm font-medium">Ҳужжат тури</span>
        <select name="doc_type" defaultValue="minister_order" className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm">
          {DOC_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="text-sm font-medium">Номи (ихтиёрий)</span>
        <input name="title" className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm" />
      </label>

      <label
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={() => setDrag(false)}
        className={`flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-4 py-7 text-center text-sm transition-all ${drag ? "border-brand-500 bg-brand-50 scale-[1.01]" : "border-stone-300 bg-white/70 hover:border-brand-400"}`}
      >
        <svg viewBox="0 0 24 24" className="size-7 text-brand-600" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>
        <span className="mt-2 font-medium">{fileName || "Файлни шу ерга ташланг ёки танлаш учун босинг"}</span>
        <span className="text-xs text-stone-500">.docx, .html, .txt (эски .doc ни .docx қилиб сақланг)</span>
        <input type="file" name="file" accept=".docx,.html,.htm,.txt,.md" className="sr-only" onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")} />
      </label>

      <div className="text-center text-xs uppercase tracking-wide text-stone-400">ёки</div>

      <label className="block">
        <span className="text-sm font-medium">Матнни қўйинг</span>
        <textarea name="text" rows={9} placeholder="Лойиҳа матнини шу ерга нусхалаб қўйинг…" className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-serif text-[15px] leading-6" />
      </label>

      {error && <p className="text-sm text-red-700 animate-pop">{error}</p>}
      {!aiReady && <p className="text-sm text-amber-700">Сунъий ақл уланмаган: аввал Созламаларда API калитни киритинг. Матн сақланади, лекин текшириш ишламайди.</p>}
      <button disabled={pending} className="btn-primary rounded-xl px-6 py-2.5 text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Юклаяпман…" : "Рецензияни бошлаш"}
      </button>
    </form>
  );
}
