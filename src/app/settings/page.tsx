import { getSettings, maskKey, MODEL_OPTIONS, DEPTH_OPTIONS } from "@/lib/settings";
import { query } from "@/lib/db";
import { costUsd, fmtUsd, CACHE_READ_X, CACHE_WRITE_X } from "@/lib/cost";
import { saveSettings, clearKey } from "./actions";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { apiKey, model, lightModel, depth, prices } = await getSettings();
  const usage = await query<{ kind: string; model: string; n: string; inp: string; out: string; cr: string; cw: string }>(
    `select kind, model, count(*) n, sum(input_tokens) inp, sum(output_tokens) out, sum(cache_read) cr, sum(cache_write) cw
     from usage_log where at > now() - interval '30 days' group by kind, model order by sum(input_tokens + output_tokens) desc`,
  );
  const rows = usage.map((u) => {
    const t = { input: Number(u.inp), output: Number(u.out), cacheRead: Number(u.cr), cacheWrite: Number(u.cw) };
    return { ...u, t, n: Number(u.n), cost: costUsd(t, prices[u.model]) };
  });
  const priced = rows.filter((r) => r.cost !== null);
  const total = priced.reduce((a, r) => a + (r.cost ?? 0), 0);
  const unpriced = rows.length - priced.length;
  const priceModels = [...new Set([...MODEL_OPTIONS.map((m) => m.id), model, lightModel, ...usage.map((u) => u.model)])];
  const known = MODEL_OPTIONS.some((m) => m.id === model);

  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-semibold tracking-tight">Платформа созламалари</h1>
      <p className="mt-2 text-sm text-stone-600">
        Калит базада сақланади ва сақлангандан кейин ҳеч қаерда тўлиқ кўрсатилмайди.
      </p>

      <form action={saveSettings} className="mt-8 space-y-6">
        <label className="block">
          <span className="text-sm font-medium">Anthropic API калити</span>
          <input
            name="api_key"
            type="password"
            autoComplete="off"
            placeholder={apiKey ? `Сақланган: ${maskKey(apiKey)} (ўзгартирмаслик учун бўш қолдиринг)` : "sk-ant-…"}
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
            <span className="text-xs text-stone-500">Ёки модель идентификатори</span>
            <input
              name="custom_model"
              defaultValue={known ? "" : model}
              placeholder="масалан, claude-…"
              className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
            />
          </label>
        </fieldset>

        <label className="block">
          <span className="text-sm font-medium">Енгил модель</span>
          <span className="block text-xs text-stone-500">Оддий иш учун (ҳужжатларга ҳаволаларни ажратиш). Асосий модель бунга сарфланмайди.</span>
          <select name="light_model" defaultValue={lightModel} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
            {MODEL_OPTIONS.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
        </label>

        <fieldset>
          <legend className="text-sm font-medium">Харажат: модель меъёрий базадан қанча ўқийди</legend>
          <div className="mt-2 space-y-2">
            {DEPTH_OPTIONS.map((d) => (
              <label key={d.id} className="flex items-center gap-3 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm cursor-pointer has-[:checked]:border-stone-900">
                <input type="radio" name="depth" value={d.id} defaultChecked={d.id === depth} />
                <span>{d.label} <span className="text-xs text-stone-500">— {d.hint}</span></span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-sm font-medium">Нархлар (1 млн токен учун, АҚШ доллари)</legend>
          <p className="mt-1 text-xs text-stone-500">
            Нархлар Anthropic нархномаси бўйича аввалдан киритилган (Haiku — 100 минг токенгача сўровлар учун). Ўзгарган бўлса, шу ерда тузатинг. Кешдан ўқиш кириш нархининг {CACHE_READ_X * 100}%, кешга ёзиш {CACHE_WRITE_X * 100}% деб ҳисобланади.
          </p>
          <div className="mt-2 overflow-hidden rounded-xl border border-stone-200 bg-white">
            <div className="grid grid-cols-[1fr_6rem_6rem] gap-2 border-b border-stone-200 bg-stone-50 px-3 py-1.5 text-xs text-stone-500">
              <span>Модель</span><span>Кириш</span><span>Чиқиш</span>
            </div>
            {priceModels.map((m) => (
              <div key={m} className="grid grid-cols-[1fr_6rem_6rem] items-center gap-2 border-b border-stone-100 px-3 py-1.5 text-sm last:border-0">
                <span className="truncate">{m}</span>
                <input name={`price_in:${m}`} inputMode="decimal" defaultValue={prices[m]?.in ?? ""} placeholder="0.00" className="rounded-lg border border-stone-300 px-2 py-1 text-sm" />
                <input name={`price_out:${m}`} inputMode="decimal" defaultValue={prices[m]?.out ?? ""} placeholder="0.00" className="rounded-lg border border-stone-300 px-2 py-1 text-sm" />
              </div>
            ))}
          </div>
        </fieldset>

        <div className="flex items-center gap-3">
          <button className="btn-primary rounded-xl px-5 py-2 text-sm font-medium text-white">Сақлаш</button>
          <span className="text-xs text-stone-500">Ҳозир: {model}</span>
        </div>
      </form>

      <section className="mt-10">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium">30 кунлик харажат</h2>
          {priced.length > 0 && <div className="text-lg font-semibold">{fmtUsd(total)}</div>}
        </div>
        {unpriced > 0 && rows.length > 0 && (
          <p className="mt-1 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Баъзи моделлар учун нарх киритилмаган: улар жами сумма ва нархда ҳисобга олинмаган.</p>
        )}
        {rows.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">Моделга мурожаатлар ҳали бўлмаган.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="mt-2 w-full text-xs tabular-nums">
              <thead className="text-left text-stone-500">
                <tr><th className="py-1">Нима</th><th>Модель</th><th className="text-right">Марта</th><th className="text-right">Кириш</th><th className="text-right">Кеш ўқиш</th><th className="text-right">Кеш ёзиш</th><th className="text-right">Чиқиш</th><th className="text-right">Нарх</th><th className="text-right">Ўртача</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.kind + r.model} className="border-t border-stone-200">
                    <td className="py-1">{({ review: "Текширув", skeleton: "Шакл", outline: "Режа", write: "Бўлимлар", mentor: "Маслаҳатчи", refs: "Ҳаволалар" } as Record<string, string>)[r.kind] ?? r.kind}</td>
                    <td>{r.model}</td>
                    <td className="text-right">{r.n}</td>
                    <td className="text-right">{r.t.input.toLocaleString("ru")}</td>
                    <td className="text-right">{r.t.cacheRead.toLocaleString("ru")}</td>
                    <td className="text-right">{r.t.cacheWrite.toLocaleString("ru")}</td>
                    <td className="text-right">{r.t.output.toLocaleString("ru")}</td>
                    <td className="text-right font-medium">{r.cost === null ? "—" : fmtUsd(r.cost)}</td>
                    <td className="text-right text-stone-500">{r.cost === null ? "—" : fmtUsd(r.cost / r.n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-stone-500">Ҳисоб Созламаларда киритган нархларингиз бўйича; ҳақиқий ҳисоб-китоб Anthropic кабинетида. Ҳар бир амал тугагач, унинг харажати ҳам кўрсатилади.</p>
      </section>

      {apiKey && (
        <form action={clearKey} className="mt-8">
          <button className="text-sm text-red-700 underline underline-offset-2">Сақланган калитни ўчириш</button>
        </form>
      )}
    </div>
  );
}
