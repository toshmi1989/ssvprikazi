import { query } from "@/lib/db";
import { uploadRegulation, toggleDocument } from "./actions";

export const dynamic = "force-dynamic";

type Doc = { is_active: boolean; id: number; slug: string; short_name: string; title: string; kind: string; edition_note: string | null; lex_doc_id: string | null; n: string };
type Hit = { id: number; short_name: string; heading_path: string | null; text: string; anchor_id: string | null; lex_doc_id: string | null };

export default async function Library({ searchParams }: PageProps<"/library">) {
  const sp = await searchParams;
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.trim() ?? "";

  const docs = await query<Doc>(
    `select d.*, (select count(*) from clauses c where c.document_id = d.id) n
     from documents d order by d.id`,
  );
  const hits = q
    ? await query<Hit>(
        `select c.id, d.short_name, c.heading_path, c.text, c.anchor_id, d.lex_doc_id
         from clauses c join documents d on d.id = c.document_id
         where d.is_active and c.text ilike '%' || $1 || '%' and not c.is_note
         order by similarity(c.text, $1) desc limit 30`,
        [q],
      )
    : [];

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Регуляторика</h1>
      <p className="mt-2 text-sm text-stone-600">Документы, по которым наставник проверяет проекты и на которые будет ссылаться.</p>

      <form className="mt-6">
        <input
          name="q"
          defaultValue={q}
          placeholder="Поиск по тексту норм…"
          className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
        />
      </form>

      {q && (
        <section className="mt-6 space-y-3">
          <div className="text-sm text-stone-500">Найдено: {hits.length}</div>
          {hits.map((h) => (
            <article key={h.id} className="rounded-xl border border-stone-200 bg-white p-4">
              <div className="text-xs text-stone-500">
                {h.short_name}
                {h.heading_path ? ` · ${h.heading_path}` : ""}
              </div>
              <p className="mt-1 text-sm whitespace-pre-line">{h.text}</p>
              {h.lex_doc_id && h.anchor_id && (
                <a className="mt-2 inline-block text-xs text-sky-700 underline" target="_blank" rel="noreferrer" href={`https://lex.uz/docs/${h.lex_doc_id}#${h.anchor_id}`}>
                  на lex.uz
                </a>
              )}
            </article>
          ))}
        </section>
      )}

      <ul className="mt-8 space-y-3">
        {docs.map((d) => (
          <li key={d.id} className={`rounded-xl border border-stone-200 bg-white p-4 ${d.is_active ? "" : "opacity-50"}`}>
            <div className="flex items-baseline justify-between gap-4">
              <div className="font-medium">{d.short_name}</div>
              <div className="text-xs text-stone-500 shrink-0">{d.n} абзацев{d.kind === "template" ? " · пособие" : ""}</div>
            </div>
            <div className="text-sm text-stone-600 mt-1">{d.title}</div>
            {d.edition_note && <div className="text-xs text-stone-500 mt-2">{d.edition_note}</div>}
            <form action={toggleDocument.bind(null, d.id, !d.is_active)} className="mt-2">
              <button className="text-xs underline text-stone-500">
                {d.is_active ? "Исключить из проверок (утратил силу)" : "Вернуть в проверки"}
              </button>
            </form>
          </li>
        ))}
      </ul>
    
      <section className="mt-10 rounded-xl border border-dashed border-stone-300 p-5">
        <h2 className="font-medium">Добавить документ</h2>
        <p className="text-sm text-stone-500 mt-1">
          Файл .doc/.html, сохранённый со страницы lex.uz, или .docx-пособие. Документ с тем же названием будет обновлён.
        </p>
        <form action={uploadRegulation} className="mt-4 space-y-3">
          <input type="file" name="file" accept=".doc,.html,.htm,.docx" required className="text-sm" />
          <input name="short_name" placeholder="Короткое название, например: ВМ қарори № 469" className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
          <input name="title" placeholder="Полное название" className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
          <input name="edition_note" placeholder="Редакция / дата" className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
          <button className="rounded-lg bg-stone-900 px-4 py-2 text-sm text-white hover:bg-stone-700">Загрузить</button>
        </form>
      </section>
    </div>
  );
}
