import Link from "next/link";
import { query } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { docTypeLabel } from "@/lib/drafts";
import { Orb } from "@/components/Orb";

export const dynamic = "force-dynamic";

const delay = (n: number) => ({ animationDelay: `${n * 90}ms` });

export default async function Home() {
  const [{ docs, paras }] = await query<{ docs: number; paras: number }>(
    "select (select count(*)::int from documents where is_active) docs, (select count(*)::int from clauses) paras",
  );
  const { apiKey, model } = await getSettings();
  const recent = await query<{ id: number; title: string; doc_type: string; updated_at: Date; open_findings: number }>(
    `select d.id, d.title, d.doc_type, d.updated_at,
       (select count(*)::int from findings f join reviews r on r.id=f.review_id
         where r.draft_id=d.id and f.status='pending' and r.id=(select max(id) from reviews where draft_id=d.id)) open_findings
     from drafts d order by d.updated_at desc limit 4`,
  );

  return (
    <div className="max-w-4xl">
      <div className="flex items-center gap-5 animate-fade-up">
        <Orb size={64} className="animate-float" />
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Ассалому алайкум!</h1>
          <p className="mt-1 text-lg text-stone-600">Бугун нима қиламиз?</p>
        </div>
      </div>

      <div className="mt-8 grid gap-5 md:grid-cols-2">
        <Link href="/drafts/new" style={delay(1)} className="glow-card animate-fade-up group rounded-3xl border border-stone-200 bg-white/90 p-7">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 transition-transform group-hover:rotate-6 group-hover:scale-110">
            <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.500 3.500a2.100 2.100 0 013 3L7 19l-4 1 1-4z" /></svg>
          </div>
          <h2 className="mt-5 text-xl font-semibold">Янги лойиҳа яратиш</h2>
          <p className="mt-2 text-sm leading-6 text-stone-600">Нима расмийлаштириш кераклигини ёзинг: маслаҳатчи меъёрий базангиз асосида ҳужжат шаклини тайёрлайди ва керакли ҳужжатларни lex.uz дан топади.</p>
          <div className="mt-5 text-sm font-medium text-brand-700">Бошлаш <span className="inline-block transition-transform group-hover:translate-x-1.5">→</span></div>
        </Link>

        <Link href="/review" style={delay(2)} className="glow-card animate-fade-up group rounded-3xl border border-stone-200 bg-white/90 p-7">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 transition-transform group-hover:-rotate-6 group-hover:scale-110">
            <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M9 12l2 2 4-4M12 3l7 3v6c0 4.500-3 7.500-7 9-4-1.500-7-4.500-7-9V6z" /></svg>
          </div>
          <h2 className="mt-5 text-xl font-semibold">Тайёр лойиҳани рецензия қилиш</h2>
          <p className="mt-2 text-sm leading-6 text-stone-600">Матнни қўйинг ёки файлни юкланг: маслаҳатчи хатоларни меъёрларга солиштириб топади, ҳужжатларга ҳаволаларни lex.uz да текширади. Ҳар бир тузатишни ўзингиз ҳал қиласиз.</p>
          <div className="mt-5 text-sm font-medium text-amber-700">Текширишни бошлаш <span className="inline-block transition-transform group-hover:translate-x-1.5">→</span></div>
        </Link>
      </div>

      <div className="mt-6 flex flex-wrap gap-3 text-sm animate-fade-up" style={delay(3)}>
        <Link href="/library" className="rounded-full border border-stone-200 bg-white/80 px-4 py-1.5 hover:border-brand-300 transition-colors">
          <span className="text-emerald-600">●</span> Меъёрий база: {docs} ҳужжат, {paras} банд
        </Link>
        {apiKey ? (
          <Link href="/settings" className="rounded-full border border-stone-200 bg-white/80 px-4 py-1.5 hover:border-brand-300 transition-colors">
            <span className="text-emerald-600">●</span> Сунъий ақл уланган: {model}
          </Link>
        ) : (
          <Link href="/settings" className="rounded-full border border-amber-300 bg-amber-50 px-4 py-1.5 text-amber-800 hover:bg-amber-100 transition-colors">
            ● Сунъий ақл уланмаган: Созламаларда API калитни киритинг
          </Link>
        )}
      </div>

      {recent.length > 0 && (
        <section className="mt-10 animate-fade-up" style={delay(4)}>
          <div className="flex items-baseline justify-between">
            <h2 className="font-medium text-stone-700">Охирги лойиҳалар</h2>
            <Link href="/drafts" className="text-sm text-brand-700 hover:underline">Барчаси</Link>
          </div>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {recent.map((r) => (
              <li key={r.id}>
                <Link href={`/drafts/${r.id}`} className="block rounded-2xl border border-stone-200 bg-white/90 p-4 transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md">
                  <div className="flex justify-between gap-3">
                    <div className="font-medium truncate">{r.title}</div>
                    {Number(r.open_findings) > 0 && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">{r.open_findings} та изоҳ</span>}
                  </div>
                  <div className="mt-1 text-xs text-stone-500">{docTypeLabel(r.doc_type)} · {new Date(r.updated_at).toLocaleDateString("uz-Cyrl-UZ")}</div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
