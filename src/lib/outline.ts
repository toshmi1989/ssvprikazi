/** Режа (план) документа: список элементов, из которых код сам собирает нумерованный текст. Модуль чистый. */
export type OutlineKind = "preamble" | "chapter" | "clause" | "annex";
export type OutlineItem = { kind: OutlineKind; title: string; brief: string };
export type NumberedItem = OutlineItem & { num: string; scope: string };

export const KIND_LABEL: Record<OutlineKind, string> = {
  preamble: "Реквизит ва муқаддима",
  chapter: "Боб",
  clause: "Банд",
  annex: "Илова",
};

/** Нумерация: главы идут подряд, пункты нумеруются сквозь главы, в приложении нумерация пунктов начинается заново. */
export function numberOutline(items: OutlineItem[]): NumberedItem[] {
  let chapter = 0;
  let clause = 0;
  let annex = 0;
  let scope = "main";
  return items.map((it) => {
    if (it.kind === "chapter") { chapter++; return { ...it, num: `${chapter}-боб`, scope }; }
    if (it.kind === "annex") { annex++; clause = 0; chapter = 0; scope = `an${annex}`; return { ...it, num: `${annex}-илова`, scope }; }
    if (it.kind === "clause") { clause++; return { ...it, num: `${clause}`, scope }; }
    return { ...it, num: "", scope };
  });
}

/** Режа как текст для модели: она видит номера и может ссылаться на них. */
export function outlineText(items: OutlineItem[], unit: "банд" | "модда" = "банд"): string {
  return numberOutline(items)
    .map((it) => {
      if (it.kind === "preamble") return `Реквизитлар ва муқаддима: ${it.title}`;
      if (it.kind === "chapter") return `${it.num}. ${it.title}`;
      if (it.kind === "annex") return `${it.num}: ${it.title}`;
      return `  ${it.num}-${unit}: ${it.title}`;
    })
    .join("\n");
}
