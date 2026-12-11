"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/login/actions";
import { Orb } from "./Orb";

const I = (d: string) => (
  <svg viewBox="0 0 24 24" className="size-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

const items = [
  { href: "/", label: "Бош саҳифа", icon: I("M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10") },
  { href: "/drafts/new", label: "Лойиҳа яратиш", icon: I("M12 5v14M5 12h14") },
  { href: "/review", label: "Рецензия", icon: I("M9 12l2 2 4-4M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.500-7-4.500-7-9V6z") },
  { href: "/drafts", label: "Лойиҳалар", icon: I("M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6") },
  { href: "/library", label: "Меъёрий база", icon: I("M4 5a2 2 0 012-2h12v16H6a2 2 0 00-2 2zM4 19a2 2 0 012-2h12") },
  { href: "/settings", label: "Созламалар", icon: I("M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-1.500-3-2.200.5-1.300-1.300L16.500 5l-3-1.500-1 2h-1.800l-1-2L6.500 5l.5 2.200L5.700 8.500 3.500 8 2 11l2 1v1.800l-2 1L3.500 18l2.200-.5 1.300 1.300L6.500 21l3 1.500 1-2h1.800l1 2 3-1.500-.5-2.200 1.300-1.300 2.200.5L22 15l-2-1z") },
];

export function Sidebar() {
  const path = usePathname();
  const active = (href: string) =>
    href === "/" ? path === "/" : href === "/drafts" ? path === "/drafts" || (path.startsWith("/drafts/") && !path.startsWith("/drafts/new")) : path.startsWith(href);
  if (path === "/login") return null;

  return (
    <>
      <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-stone-200/80 bg-white/70 backdrop-blur min-h-screen px-4 py-6 sticky top-0 self-start h-screen">
        <Link href="/" className="mb-8 flex items-center gap-3 group">
          <Orb size={38} className="transition-transform group-hover:scale-110" />
          <div>
            <div className="text-lg font-semibold tracking-tight leading-5">Буйруқ</div>
            <div className="text-xs text-stone-500">буйруқлар бўйича маслаҳатчи</div>
          </div>
        </Link>
        <nav className="flex flex-col gap-1">
          {items.map((i, n) => (
            <Link
              key={i.href}
              href={i.href}
              style={{ animationDelay: `${n * 50}ms` }}
              className={`animate-slide-in relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all ${
                active(i.href) ? "bg-brand-50 text-brand-800 font-medium shadow-[inset_0_0_0_1px_rgb(169_226_225)]" : "text-stone-600 hover:bg-stone-100 hover:translate-x-0.5"
              }`}
            >
              {active(i.href) && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-full bg-brand-500 animate-pop" />}
              {i.icon}
              {i.label}
            </Link>
          ))}
        </nav>
        <form action={logout} className="mt-auto px-3">
          <button className="text-xs text-stone-400 hover:text-stone-700 transition-colors">Чиқиш</button>
        </form>
      </aside>

      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 flex justify-around border-t border-stone-200 bg-white/90 backdrop-blur px-1 py-1.5">
        {items.map((i) => (
          <Link key={i.href} href={i.href} className={`flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] ${active(i.href) ? "text-brand-700" : "text-stone-500"}`}>
            {i.icon}
            <span className="max-w-14 truncate">{i.label}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
