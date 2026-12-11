import type { RefResult } from "./verify";

/** Проблемные ссылки превращаются в замечания рецензии (basis = lex). Без проблем замечаний нет. */
export function refFindings(results: RefResult[]) {
  const out: { severity: string; quote: string; problem: string; explanation: string; label: string; url: string | null }[] = [];
  for (const r of results) {
    const head = r.title ? `«${r.title.slice(0, 120)}»` : "акт";
    if (r.verdict === "lost_force")
      out.push({ severity: "critical", quote: r.raw, problem: `Ссылка на акт, утративший силу: ${head}`, explanation: r.detail, label: "lex.uz", url: r.url });
    else if (r.verdict === "inactive")
      out.push({ severity: "critical", quote: r.raw, problem: `Ссылка на акт, который не действует: ${head}`, explanation: r.detail, label: "lex.uz", url: r.url });
    else if (r.verdict === "not_found")
      out.push({ severity: "major", quote: r.raw, problem: "Акт из ссылки не найден на lex.uz", explanation: r.detail, label: "lex.uz", url: null });
    else if (r.verdict === "ambiguous")
      out.push({ severity: "major", quote: r.raw, problem: "Ссылку не удалось однозначно сопоставить с актом", explanation: r.detail, label: "lex.uz", url: r.url });
    else if (r.verdict === "in_force" && /ожидаются изменения/.test(r.detail))
      out.push({ severity: "advice", quote: r.raw, problem: `Акт действует, но для него уже назначены изменения: ${head}`, explanation: r.detail, label: "lex.uz", url: r.url });
  }
  return out;
}

