import { getSettings, maskKey, MODEL_OPTIONS, DEPTH_OPTIONS } from "@/lib/settings";
import { query } from "@/lib/db";
import { saveSettings, clearKey } from "./actions";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { apiKey, model, lightModel, depth } = await getSettings();
  const usage = await query<{ kind: string; model: string; n: string; inp: string; out: string; cr: string }>(
    `select kind, model, count(*) n, sum(input_tokens) inp, sum(output_tokens) out, sum(cache_read) cr
     from usage_log where at > now() - interval '30 days' group by kind, model order by sum(input_tokens + output_tokens) desc`,
  );
  const known = MODEL_OPTIONS.some((m) => m.id === model);

  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-semibold tracking-tight">Настройки платформы</h1>
      <p className="mt-2 text-sm text-stone-600">
        Ключ хранится в вашей базе PostgreSQL и после сохранения нигде не показывается целиком.
      </p>

      <form action={saveSettings} className="mt-8 space-y-6">
        <label className="block">
          <span className="text-sm font-medium">Anthropic API-ключ</span>
          <input
            name="api_key"
            type="password"
            autoComplete="off"
            placeholder={apiKey ? `Сохранён: ${maskKey(apiKey)} (оставьте пустым, чтобы не менять)` : "sk-ant-…"}
            className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-stone-400"
          />
        </label>

        <fieldset>
          <legend className="text-sm font-medium">Модель</legend>
          <div className="mt-2 space-y-2">
            {MODEL_OPTIONS.map((m) => (
              <label key={m.id} className="flex items-center gap-3 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm cursor-pointer has-[:checked]:border-stone-900">
                <input type="radio" name="model" value={m.id} defaultChecked={m.id === model} />
                {m.label}
              </label>
            ))}
          </div>
          <label className="block mt-3">
            <span className="text-xs text-stone-500">Или свой идентификатор модели</span>
            <input
              name="custom_model"
              defaultValue={known ? "" : model}
              placeholder="например, claude-…"
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
            />
          </label>
        </fieldset>

        <label className="block">
          <span className="text-sm font-medium">Лёгкая модель</span>
          <span className="block text-xs text-stone-500">Для простой работы (выделение ссылок на акты). Основная модель на это не тратится.</span>
          <select name="light_model" defaultValue={lightModel} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
            {MODEL_OPTIONS.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
        </label>

        <fieldset>
          <legend className="text-sm font-medium">Расход: сколько регуляторики читает модель</legend>
          <div className="mt-2 space-y-2">
            {DEPTH_OPTIONS.map((d) => (
              <label key={d.id} className="flex items-center gap-3 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm cursor-pointer has-[:checked]:border-stone-900">
                <input type="radio" name="depth" value={d.id} defaultChecked={d.id === depth} />
                <span>{d.label} <span className="text-xs text-stone-500">— {d.hint}</span></span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex items-center gap-3">
          <button className="rounded-lg bg-stone-900 px-4 py-2 text-sm text-white hover:bg-stone-700">Сохранить</button>
          <span className="text-xs text-stone-500">Сейчас: {model}</span>
        </div>
      </form>

      <section className="mt-10">
        <h2 className="text-sm font-medium">Расход за 30 дней</h2>
        {usage.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">Обращений к модели пока не было.</p>
        ) : (
          <table className="mt-2 w-full text-xs">
            <thead className="text-left text-stone-500">
              <tr><th className="py-1">Что</th><th>Модель</th><th className="text-right">Раз</th><th className="text-right">Вход</th><th className="text-right">Из кеша</th><th className="text-right">Выход</th></tr>
            </thead>
            <tbody>
              {usage.map((u) => (
                <tr key={u.kind + u.model} className="border-t border-stone-200">
                  <td className="py-1">{({ review: "Проверка", skeleton: "Каркас", mentor: "Наставник", refs: "Ссылки" } as Record<string, string>)[u.kind] ?? u.kind}</td>
                  <td>{u.model}</td>
                  <td className="text-right">{u.n}</td>
                  <td className="text-right">{Number(u.inp).toLocaleString("ru")}</td>
                  <td className="text-right">{Number(u.cr).toLocaleString("ru")}</td>
                  <td className="text-right">{Number(u.out).toLocaleString("ru")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-2 text-xs text-stone-500">Токены из кеша стоят в разы дешевле обычных входных.</p>
      </section>

      {apiKey && (
        <form action={clearKey} className="mt-8">
          <button className="text-sm text-red-700 underline underline-offset-2">Удалить сохранённый ключ</button>
        </form>
      )}
    </div>
  );
}
