import { query } from "./db";
import type { Prices } from "./cost";

export type Depth = "economy" | "standard" | "deep";

export type PlatformSettings = {
  apiKey: string;
  model: string;
  /** Лёгкая модель для простой работы (выделение ссылок): в разы дешевле основной */
  lightModel: string;
  /** Сколько регуляторики передавать модели: меньше — дешевле, больше — внимательнее */
  depth: Depth;
  /** Цены за 1 млн токенов (USD), вводятся пользователем: расход считается по ним */
  prices: Prices;
};

export const DEFAULT_LIGHT_MODEL = "claude-haiku-5-5";

export const DEPTH_OPTIONS: { id: Depth; label: string; hint: string; cap: number; perText: number; clauseChars: number }[] = [
  { id: "economy", label: "Тежамкор", hint: "тахминан 15 банд, энг арзон", cap: 15, perText: 1, clauseChars: 700 },
  { id: "standard", label: "Оддий", hint: "тахминан 35 банд, мувозанатли", cap: 35, perText: 2, clauseChars: 900 },
  { id: "deep", label: "Чуқур", hint: "тахминан 70 банд, 3–4 баравар қиммат", cap: 70, perText: 3, clauseChars: 1200 },
];

export const DEFAULT_MODEL = "claude-sonnet-5-5";

// Модели, из которых можно выбрать в настройках
export const MODEL_OPTIONS = [
  { id: "claude-fable-5-2", label: "Claude Fable 5.2 — энг кучли" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 — чуқур таҳлил" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — тезлик ва сифат мувозанати" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — тез ва арзон" },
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
    prices: parsePrices(map.prices),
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

function parsePrices(raw: string | undefined): Prices {
  try {
    const o = JSON.parse(raw ?? "{}") as Prices;
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}
