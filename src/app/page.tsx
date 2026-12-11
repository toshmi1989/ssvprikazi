import Link from "next/link";
import { query } from "@/lib/db";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [{ docs, paras }] = await query<{ docs: number; paras: number }>(
    "select (select count(*)::int from documents where is_active) docs, (select count(*)::int from clauses) paras",
  );
  const { apiKey, model } = await getSettings();

  const steps = [
    { done: Number(docs) > 0, title: "Загрузить регуляторику", text: `${docs} документов, ${paras} абзацев в базе`, href: "/library" },
    { done: !!apiKey, title: "Подключить ИИ", text: apiKey ? `Модель: ${model}` : "Вставьте API-ключ и выберите модель", href: "/settings" },
    { done: false, title: "Создать или проверить проект", text: "Наставник подготовит каркас и проверит текст по вашей регуляторике", href: "/drafts" },
  ];

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Здравствуйте. С чего начнём?</h1>
      <p className="mt-2 text-stone-600 max-w-2xl">
        Я помогу подготовить проект приказа и проверить готовый: найду расхождения с вашей регуляторикой,
        покажу, на какой пункт опираюсь, а решение о каждой правке остаётся за вами.
      </p>

      <ol className="mt-8 space-y-3">
        {steps.map((s, i) => {
          const body = (
            <div className="flex items-start gap-4 rounded-xl border border-stone-200 bg-white p-4 hover:border-stone-300 transition-colors">
              <div
                className={`mt-0.5 h-6 w-6 shrink-0 rounded-full text-xs flex items-center justify-center ${
                  s.done ? "bg-emerald-600 text-white" : "bg-stone-200 text-stone-600"
                }`}
              >
                {s.done ? "✓" : i + 1}
              </div>
              <div>
                <div className="font-medium">{s.title}</div>
                <div className="text-sm text-stone-500">{s.text}</div>
              </div>
            </div>
          );
          return <li key={s.title}>{s.href ? <Link href={s.href}>{body}</Link> : body}</li>;
        })}
      </ol>
    </div>
  );
}
