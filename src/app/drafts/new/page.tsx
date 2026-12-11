import { DOC_TYPES } from "@/lib/drafts";
import { getSettings } from "@/lib/settings";
import { createDraft } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewDraft() {
  const { apiKey } = await getSettings();
  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-semibold tracking-tight">Новый проект</h1>
      <p className="mt-2 text-sm text-stone-600">
        Расскажите, что нужно оформить, и наставник подготовит каркас по вашей регуляторике.
        {!apiKey && " ИИ пока не подключён, поэтому будет базовая заготовка."}
      </p>
      <form action={createDraft} className="mt-8 space-y-5">
        <label className="block">
          <span className="text-sm font-medium">Вид документа</span>
          <select name="doc_type" className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" defaultValue="minister_order">
            {DOC_TYPES.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium">Рабочее название (необязательно)</span>
          <input name="title" className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
        </label>
        <label className="block">
          <span className="text-sm font-medium">О чём документ?</span>
          <textarea
            name="brief"
            rows={5}
            placeholder="Например: утвердить положение о порядке … и признать утратившим силу приказ №… "
            className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
          />
        </label>
        <button className="rounded-lg bg-stone-900 px-4 py-2 text-sm text-white hover:bg-stone-700">Создать</button>
      </form>
    </div>
  );
}
