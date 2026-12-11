import crypto from "node:crypto";
import { cookies } from "next/headers";

/**
 * Вход по одному паролю (APP_PASSWORD). Сессия — подписанная кука (SESSION_SECRET), срок 30 дней.
 * Без обеих переменных приложение закрыто целиком (кроме /healthz): открытый доступ не включается по умолчанию.
 */
export const SESSION_COOKIE = "session";
const TTL_S = 30 * 24 * 3600;

export const authDisabled = () => process.env.AUTH_DISABLED === "1" && process.env.NODE_ENV !== "production";
export const authConfigured = () => !!process.env.APP_PASSWORD && !!process.env.SESSION_SECRET;

const sig = (exp: string) => crypto.createHmac("sha256", process.env.SESSION_SECRET ?? "").update("session:" + exp).digest("hex");

export function makeToken(now = Date.now()): string {
  const exp = String(Math.floor(now / 1000) + TTL_S);
  return `${exp}.${sig(exp)}`;
}

export function verifyToken(token: string | undefined, now = Date.now()): boolean {
  if (!token || !authConfigured()) return false;
  const [exp, mac] = token.split(".");
  if (!exp || !mac || !/^\d+$/.test(exp) || Number(exp) * 1000 < now) return false;
  const want = Buffer.from(sig(exp));
  const got = Buffer.from(mac);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

export function checkPassword(input: string): boolean {
  const pw = process.env.APP_PASSWORD ?? "";
  if (!pw) return false;
  const a = crypto.createHash("sha256").update(input).digest();
  const b = crypto.createHash("sha256").update(pw).digest();
  return crypto.timingSafeEqual(a, b);
}

export const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: TTL_S,
};

/** Проверка внутри серверных действий и обработчиков: прокси — первая линия, это вторая. */
export async function requireAuth() {
  if (authDisabled()) return;
  const jar = await cookies();
  if (!verifyToken(jar.get(SESSION_COOKIE)?.value)) throw new Error("Тизимга кирилмаган");
}
