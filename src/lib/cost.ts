export type Price = { in: number; out: number }; // USD за 1 млн токенов
export type Prices = Record<string, Price>;
export type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number };

/** Чтение из кеша стоит 0,1 от входа, запись в кеш (5 минут) — 1,25 от входа: стандартная схема Anthropic. */
export const CACHE_READ_X = 0.1;
export const CACHE_WRITE_X = 1.25;

export function costUsd(t: Tokens, p: Price | undefined): number | null {
  if (!p || !(p.in > 0) || !(p.out > 0)) return null;
  return (t.input * p.in + t.cacheRead * p.in * CACHE_READ_X + t.cacheWrite * p.in * CACHE_WRITE_X + t.output * p.out) / 1000000;
}

export const fmtUsd = (v: number) => (v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`);
