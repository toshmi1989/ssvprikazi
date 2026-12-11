import { getSettings, maskKey, MODEL_OPTIONS } from "@/lib/settings";
import { saveSettings, clearKey } from "./actions";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { apiKey, model } = await getSettings();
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

        <div className="flex items-center gap-3">
          <button className="rounded-lg bg-stone-900 px-4 py-2 text-sm text-white hover:bg-stone-700">Сохранить</button>
          <span className="text-xs text-stone-500">Сейчас: {model}</span>
        </div>
      </form>

      {apiKey && (
        <form action={clearKey} className="mt-8">
          <button className="text-sm text-red-700 underline underline-offset-2">Удалить сохранённый ключ</button>
        </form>
      )}
    </div>
  );
}
