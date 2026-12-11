import crypto from "node:crypto";
import { query } from "./db";

/**
 * Word плагини учун алоҳида токен: плагин браузер сессиясидан фойдаланмайди.
 * Токен «Созламалар»да яратилади; ким билади — шу плагин орқали рецензия қила олади, бошқа ҳеч нарса эмас.
 */
export async function getAddinToken(): Promise<string> {
  const [r] = await query<{ value: string }>("select value from settings where key = 'addin_token'");
  return r?.value ?? "";
}

export function newAddinToken(): string {
  return "bw_" + crypto.randomBytes(24).toString("base64url");
}

export async function addinAuthorized(req: Request): Promise<boolean> {
  const want = await getAddinToken();
  if (!want) return false;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const a = crypto.createHash("sha256").update(got).digest();
  const b = crypto.createHash("sha256").update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

export const unauthorized = () => new Response(JSON.stringify({ error: "Токен нотўғри ёки киритилмаган" }), { status: 401, headers: { "Content-Type": "application/json" } });
