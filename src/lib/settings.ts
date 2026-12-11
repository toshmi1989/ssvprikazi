import { query } from "./db";

export type Depth = "economy" | "standard" | "deep";

export type PlatformSettings = {
  apiKey: string;
  model: string;
  /** Лёгкая модель для простой работы (выделение ссылок): в разы дешевле основной */
  lightModel: string;
  /** Сколько регуляторики передавать модели: меньше — дешевле, больше — внимательнее */
  depth: Depth;
};

export const DEFAULT_LIGHT_MODEL = "claude-haiku-5-5";

export const DEPTH_OPTIONS: { id: Depth; label: string; hint: string; cap: number; perText: number; clauseChars: number }[] = [
  { id: "economy", label: "Экономный", hint: "около 15 пунктов регуляторики, самый дешёвый", cap: 15, perText: 1, clauseChars: 700 },
  { id: "standard", label: "Обычный", hint: "около 35 пунктов, разумный баланс", cap: 35, perText: 2, clauseChars: 900 },
  { id: "deep", label: "Вдумчивый", hint: "около 70 пунктов, дороже в 3–4 раза", cap: 70, perText: 3, clauseChars: 1200 },
];

export const DEFAULT_MODEL = "claude-sonnet-5-5";

// Модели, из которых можно выбрать в настройках
export const MODEL_OPTIONS = [
  { id: "claude-fable-5-2", label: "Claude Fable 5.2 — самый сильный" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 — глубокий анализ" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — баланс скорости и качества" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — быстро и дёшево" },
];

export async function getSettings(): Promise<PlatformSettings> {
  const rows = await query<{ key: string; value: string }>("select key, value from settings");
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  // ключ из «Настроек» важнее переменной окружения ANTHROPIC_API_KEY (запасной вариант)
  const depth = (["economy", "standard", "deep"] as const).find((d) => d === map.depth) ?? "standard";
  return {
    apiKey: map.api_key || process.env.ANTHROPIC_API_KEY || "",
    model: map.model || DEFAULT_MODEL,
    lightModel: map.light_model || DEFAULT_LIGHT_MODEL,
    depth,
  };
}

export async function setSetting(key: string, value: string) {
  await query(
    `insert into settings(key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, value],
  );
}

export function maskKey(key: string) {
  if (!key) return "";
  return key.length <= 12 ? "••••" : `${key.slice(0, 7)}••••••${key.slice(-4)}`;
}
