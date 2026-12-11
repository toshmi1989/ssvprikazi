import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Для карточки на портале: 200 ok, если база отвечает; иначе 503. Без авторизации. */
export async function GET() {
  try {
    await query("select 1");
    return new Response("ok", { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("healthz: база недоступна:", e);
    return new Response("db unavailable", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
}
