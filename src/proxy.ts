import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, authConfigured, authDisabled, verifyToken } from "@/lib/auth";

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/healthz" || pathname === "/login") return NextResponse.next();
  // Word плагини: саҳифа ва манифест маълумотсиз (очиқ), API эса ўз токени билан ҳимояланган (src/lib/addinAuth.ts)
  if (pathname.startsWith("/addin/") || pathname.startsWith("/api/addin/")) return NextResponse.next();
  if (authDisabled()) return NextResponse.next();

  if (!authConfigured()) {
    return new NextResponse("Созланмаган: .env да APP_PASSWORD ва SESSION_SECRET ни киритинг", { status: 503 });
  }
  if (verifyToken(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  // Next требует абсолютный адрес; за Caddy схема и хост приходят из его заголовков
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  return NextResponse.redirect(`${proto}://${host}/login`);
}

export const config = {
  // статические файлы Next не закрываем: в них нет данных
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
