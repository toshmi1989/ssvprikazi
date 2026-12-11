import { query } from "./db";

export type PlatformSettings = {
  apiKey: string;
  model: string;
};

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
  return { apiKey: map.api_key || process.env.ANTHROPIC_API_KEY || "", model: map.model ?? DEFAULT_MODEL };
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
