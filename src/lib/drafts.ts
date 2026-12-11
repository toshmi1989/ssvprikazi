export const DOC_TYPES = [
  { id: "minister_order", label: "Приказ министра (ведомственный НПА)", uz: "Вазир буйруғи", normative: true },
  { id: "vm_resolution", label: "Постановление Кабинета министров", uz: "Вазирлар Маҳкамасининг қарори", normative: true },
  { id: "president_resolution", label: "Постановление Президента", uz: "Президентнинг қарори", normative: true },
  { id: "president_decree", label: "Указ Президента", uz: "Президентнинг фармони", normative: true },
  { id: "hr_order", label: "Кадровый приказ", uz: "Кадрлар бўйича буйруқ", normative: false },
  { id: "other", label: "Распорядительный приказ / другое", uz: "Буйруқ", normative: false },
] as const;

export type DocTypeId = (typeof DOC_TYPES)[number]["id"];

export const docTypeLabel = (id: string) => DOC_TYPES.find((t) => t.id === id)?.label ?? id;
export const docTypeUz = (id: string) => DOC_TYPES.find((t) => t.id === id)?.uz ?? "";
export const isNormative = (id: string) => DOC_TYPES.find((t) => t.id === id)?.normative ?? false;

/** Статичный каркас на случай, когда ИИ не подключён. Это заготовка, а не норма. */
export function staticSkeleton(type: string): string {
  switch (type) {
    case "minister_order":
      return `[Идоравий номи] вазирининг
БУЙРУҒИ

[Ҳужжат номи: ... тасдиқлаш тўғрисида]

[Муқаддима: қабул қилишдан мақсад ва ҳуқуқий асос]

1. ... тасдиқлансин (иловага мувофиқ).
2. ... ўз кучини йўқотган деб топилсин.
3. Ушбу буйруқнинг ижросини назорат қилиш ... зиммасига юклансин.
4. Ушбу буйруқ расмий эълон қилинган кундан эътиборан кучга киради.

Вазир                              [Ф.И.Ш.]
`;
    case "vm_resolution":
      return `ЎЗБЕКИСТОН РЕСПУБЛИКАСИ ВАЗИРЛАР МАҲКАМАСИНИНГ
ҚАРОРИ

[Ҳужжат номи]

[Муқаддима]

Вазирлар Маҳкамаси ҚАРОР ҚИЛАДИ:

1. ...
2. ...
3. Ушбу қарорнинг ижросини назорат қилиш ... зиммасига юклансин.
`;
    case "president_resolution":
    case "president_decree":
      return `ЎЗБЕКИСТОН РЕСПУБЛИКАСИ ПРЕЗИДЕНТИНИНГ
${type === "president_decree" ? "ФАРМОНИ" : "ҚАРОРИ"}

[Ҳужжат номи]

[Муқаддима]

1. ...
2. ...
3. Ушбу ${type === "president_decree" ? "Фармон" : "қарор"}нинг ижросини назорат қилиш ... зиммасига юклансин.
`;
    case "hr_order":
      return `БУЙРУҚ

[Ходимни қабул қилиш / кўчириш / бўшатиш тўғрисида]

[Асос: меҳнат шартномаси, ариза, ...]

Буюраман:
1. ...
2. ...

Асос: ...

Раҳбар                             [Ф.И.Ш.]
`;
    default:
      return `БУЙРУҚ

[Номи]

Буюраман:
1. ...
`;
  }
}

export const SEVERITY = {
  critical: { label: "Критично", cls: "bg-red-100 text-red-800" },
  major: { label: "Существенно", cls: "bg-amber-100 text-amber-800" },
  minor: { label: "Мелочь", cls: "bg-sky-100 text-sky-800" },
  advice: { label: "Совет", cls: "bg-stone-200 text-stone-700" },
} as const;
