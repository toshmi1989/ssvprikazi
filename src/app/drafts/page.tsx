import Link from "next/link";
import { query } from "@/lib/db";
import { docTypeLabel } from "@/lib/drafts";

export const dynamic = "force-dynamic";

export default async function Drafts() {
  const rows = await query<{ id: number; title: string; doc_type: string; updated_at: Date; open_findings: number }>(
    `select d.id, d.title, d.doc_type, d.updated_at,
       (select count(*)::int from findings f join reviews r on r.id=f.review_id
         where r.draft_id=d.id and f.status='pending'
           and r.id=(select max(id) from reviews where draft_id=d.id)) open_findings
     from drafts d order by d.updated_at desc`,
  );
  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-semibold tracking-tight">Лойиҳалар</h1>
        <Link href="/drafts/new" className="btn-primary rounded-xl px-4 py-2 text-sm font-medium text-white">
          Янги лойиҳа
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="mt-8 text-stone-500">Ҳозирча бўш. Биринчи лойиҳани яратинг: маслаҳатчи шакл тайёрлашга ёрдам беради.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="animate-fade-up" style={{ animationDelay: `${Math.min(rows.indexOf(r), 8) * 50}ms` }}>
              <Link href={`/drafts/${r.id}`} className="block rounded-2xl border border-stone-200 bg-white/90 p-4 transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md">
                <div className="flex justify-between gap-4">
                  <div className="font-medium">{r.title}</div>
                  {Number(r.open_findings) > 0 && (
                    <span className="text-xs rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 shrink-0">
                      {r.open_findings} та изоҳ
                    </span>
                  )}
                </div>
                <div className="text-xs text-stone-500 mt-1">
                  {docTypeLabel(r.doc_type)} · {new Date(r.updated_at).toLocaleString("uz-Cyrl-UZ")}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
