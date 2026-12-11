import Link from "next/link";
import { logout } from "@/app/login/actions";

const items: { href: string; label: string; soon?: boolean }[] = [
  { href: "/", label: "Главная" },
  { href: "/drafts", label: "Проекты" },
  { href: "/library", label: "Регуляторика" },
  { href: "/settings", label: "Настройки" },
];

export function Sidebar() {
  return (
    <aside className="w-56 shrink-0 border-r border-stone-200 bg-white min-h-screen px-4 py-6 sticky top-0 self-start">
      <Link href="/" className="block mb-8">
        <div className="text-lg font-semibold tracking-tight">Буйруқ</div>
        <div className="text-xs text-stone-500">наставник по приказам</div>
      </Link>
      <nav className="flex flex-col gap-1">
        {items.map((i) =>
          i.soon ? (
            <span key={i.href} className="px-3 py-2 rounded-lg text-sm text-stone-400 flex justify-between">
              {i.label}
              <span className="text-[10px] uppercase tracking-wide self-center">скоро</span>
            </span>
          ) : (
            <Link
              key={i.href}
              href={i.href}
              className="px-3 py-2 rounded-lg text-sm hover:bg-stone-100 transition-colors"
            >
              {i.label}
            </Link>
          ),
        )}
      </nav>
      <form action={logout} className="mt-8 px-3">
        <button className="text-xs text-stone-400 hover:text-stone-700">Выйти</button>
      </form>
    </aside>
  );
}
