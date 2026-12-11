import type { RefResult } from "./verify";

/** Проблемные ссылки превращаются в замечания рецензии (basis = lex). Без проблем замечаний нет. */
export function refFindings(results: RefResult[]) {
  const out: { severity: string; quote: string; problem: string; explanation: string; label: string; url: string | null }[] = [];
  for (const r of results) {
    const head = r.title ? `«${r.title.slice(0, 120)}»` : "ҳужжат";
    if (r.verdict === "lost_force")
      out.push({ severity: "critical", quote: r.raw, problem: `Ўз кучини йўқотган ҳужжатга ҳавола: ${head}`, explanation: r.detail, label: "lex.uz", url: r.url });
    else if (r.verdict === "inactive")
      out.push({ severity: "critical", quote: r.raw, problem: `Амал қилмайдиган ҳужжатга ҳавола: ${head}`, explanation: r.detail, label: "lex.uz", url: r.url });
    else if (r.verdict === "not_found")
      out.push({ severity: "minor", quote: r.raw, problem: "Ҳаволадаги ҳужжат lex.uz да топилмади", explanation: `${r.detail} Агар бу эълон қилинмаган ички ҳужжат бўлса (масалан, вазирликнинг ўз буйруғи), бу нормал.`, label: "lex.uz", url: null });
    else if (r.verdict === "ambiguous")
      out.push({ severity: "minor", quote: r.raw, problem: "Ҳаволани аниқ ҳужжатга мослаб бўлмади", explanation: `${r.detail} Бошқа орган чиқарган бир хил рақамли ҳужжат бўлиши ёки ҳужжат lex.uz да эълон қилинмаган бўлиши мумкин.`, label: "lex.uz", url: r.url });
    else if (r.verdict === "in_force" && /ўзгартиришлар кутилмоқда/.test(r.detail))
      out.push({ severity: "advice", quote: r.raw, problem: `Ҳужжат амалда, лекин унга ўзгартиришлар белгиланган: ${head}`, explanation: r.detail, label: "lex.uz", url: r.url });
  }
  return out;
}

