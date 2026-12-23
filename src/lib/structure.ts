/**
 * Карта документа: разбор текста проекта на главы (боб), пункты (банд) и приложения (илова) и проверки,
 * которые выполняет код, а не модель. Модуль чистый (без базы и сервера): работает и в браузере, и на сервере.
 */

export type SectionKind = "preamble" | "chapter" | "clause" | "annex";

export type Section = {
  id: string;
  kind: SectionKind;
  number: string | null;
  /** Метка для пользователя: «3-банд», «2-боб», «1-илова, 4-банд» */
  label: string;
  title: string;
  /** «банд» (приказ, қарор) ёки «модда» (қонун лойиҳаси) */
  unit?: "банд" | "модда";
  start: number;
  end: number;
  /** "main" или id приложения: в приложениях нумерация начинается заново */
  scope: string;
  chapter: string | null;
};

export type Structure = {
  sections: Section[];
  /** номера пунктов по областям нумерации, включая подпункты («3.2») */
  numbers: Map<string, Set<string>>;
  annexNumbers: Set<string>;
  placeholders: { text: string; pos: number }[];
};

const L = "(?![\\p{L}\\d])";
const RE_ANNEX_START = new RegExp(`^(?:(\\d+)[-\\s]*)?(?:илова|ilova|приложение)${L}`, "iu");
const RE_ANNEX_END = new RegExp(`(\\d+)[-\\s]*(?:илова|ilova|приложение)\\s*$`, "iu");
const RE_CHAPTER = new RegExp(`^(\\d+|[IVXLC]+)[-\\s.]*(?:боб|bob|глава|бўлим|bo'lim|раздел)${L}[\\s.:–—-]*(.*)$`, "iu");
const RE_ARTICLE = new RegExp(`^(\\d{1,3})-\\s?модда${L}[\\s.:–—-]*(.*)$`, "iu");
const RE_CLAUSE = /^(\d{1,3})[.)]\s+(?=[\p{L}\[«"“(])/u;
const RE_SUBCLAUSE = /^(\d{1,3}(?:\.\d{1,3})+)[.)]?\s+(?=[\p{L}\[«"“(])/u;

const short = (s: string, n = 80) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

export function parseStructure(text: string): Structure {
  type Head = { pos: number; kind: Exclude<SectionKind, "preamble">; number: string | null; title: string; unit?: "банд" | "модда" };
  const heads: Head[] = [];
  const numbers = new Map<string, Set<string>>();
  const annexNumbers = new Set<string>();
  let scope = "main";
  let annexIdx = 0;

  // Заметки до заголовка самого акта («ЎЗБЕКИСТОН … БУЙРУҒИ», «ФАРМОН»…) — не пункты акта: их нумерацию не учитываем
  let actStart = 0;
  {
    let p0 = 0;
    for (const raw of text.split("\n")) {
      const t = raw.trim();
      if (p0 > 0 && t.length > 8 && t.length < 200 && t === t.toLocaleUpperCase("uz") && /(БУЙРУ[ҒГ]И|ФАРМОН|ҚАРОР|ПРИКАЗ|ПОСТАНОВЛЕНИЕ|УКАЗ|BUYRUQ)\s*$/u.test(t)) {
        if (/^\s*\d+\s*[.)]\s+\S/m.test(text.slice(0, p0))) actStart = p0;
        break;
      }
      p0 += raw.length + 1;
    }
  }

  // Қонун лойиҳаси: «1-модда.» сарлавҳалари бор бўлса, моддалар ичидаги «1.» қисмлар банд ҳисобланмайди
  const articleMode = (text.match(/^\s*\d{1,3}-\s?модда(?![\p{L}\d])/gimu) ?? []).length >= 2;

  let pos = 0;
  for (const raw of text.split("\n")) {
    const lineStart = pos;
    pos += raw.length + 1;
    const line = raw.trim();
    if (!line) continue;
    const lead = lineStart + (raw.length - raw.trimStart().length);
    if (lineStart < actStart) continue;

    let m: RegExpMatchArray | null;
    if (line.length < 170 && ((m = line.match(RE_ANNEX_START)) || (m = line.match(RE_ANNEX_END)))) {
      annexIdx++;
      const num = m[1] ?? String(annexIdx);
      scope = `an${num}`;
      annexNumbers.add(num);
      heads.push({ pos: lead, kind: "annex", number: num, title: short(line.replace(RE_ANNEX_START, "").trim() || line, 90) });
      continue;
    }
    if (line.length < 170 && (m = line.match(RE_CHAPTER))) {
      heads.push({ pos: lead, kind: "chapter", number: m[1], title: short(m[2].trim(), 90) });
      continue;
    }
    if (articleMode && line.length < 250 && (m = line.match(RE_ARTICLE))) {
      heads.push({ pos: lead, kind: "clause", number: m[1], title: short(m[2].trim(), 70), unit: "модда" });
      (numbers.get(scope) ?? numbers.set(scope, new Set()).get(scope)!).add(m[1]);
      continue;
    }
    if (articleMode) continue;
    if ((m = line.match(RE_CLAUSE))) {
      heads.push({ pos: lead, kind: "clause", number: m[1], title: short(line.slice(m[0].length).trim(), 70) });
      (numbers.get(scope) ?? numbers.set(scope, new Set()).get(scope)!).add(m[1]);
      continue;
    }
    if ((m = line.match(RE_SUBCLAUSE))) {
      (numbers.get(scope) ?? numbers.set(scope, new Set()).get(scope)!).add(m[1]);
    }
  }

  const sections: Section[] = [];
  const used = new Map<string, number>();
  const uniq = (id: string) => {
    const n = (used.get(id) ?? 0) + 1;
    used.set(id, n);
    return n === 1 ? id : `${id}~${n}`;
  };

  if (heads.length === 0 || heads[0].pos > 0) {
    const end = heads[0]?.pos ?? text.length;
    if (text.slice(0, end).trim()) {
      sections.push({ id: "pre", kind: "preamble", number: null, label: "Реквизитлар ва муқаддима", title: short(text.slice(0, end).trim().split("\n")[0], 70), start: 0, end, scope: "main", chapter: null });
    }
  }
  let curScope = "main";
  let curChapter: string | null = null;
  let curAnexLabel = "";
  let chapterLabel = "";
  heads.forEach((h, i) => {
    const end = heads[i + 1]?.pos ?? text.length;
    if (h.kind === "annex") {
      curScope = `an${h.number}`;
      curChapter = null;
      chapterLabel = "";
      curAnexLabel = `${h.number}-илова`;
      sections.push({ id: uniq(`an${h.number}`), kind: "annex", number: h.number, label: curAnexLabel, title: h.title, start: h.pos, end, scope: curScope, chapter: null });
    } else if (h.kind === "chapter") {
      const id = uniq(`${curScope}-ch${h.number}`);
      curChapter = id;
      chapterLabel = `${h.number}-боб`;
      sections.push({ id, kind: "chapter", number: h.number, label: (curAnexLabel && curScope !== "main" ? curAnexLabel + ", " : "") + chapterLabel, title: h.title, start: h.pos, end, scope: curScope, chapter: null });
    } else {
      const unit = h.unit ?? "банд";
      const base = (curScope !== "main" ? curAnexLabel + ", " : "") + `${h.number}-${unit}`;
      sections.push({ id: uniq(`${curScope}-c${h.number}`), kind: "clause", number: h.number, label: base, title: h.title, unit, start: h.pos, end, scope: curScope, chapter: curChapter });
    }
  });

  const placeholders = [...text.matchAll(/\[[^\]\n]{0,120}\]/g)].map((m) => ({ text: m[0], pos: m.index ?? 0 }));
  return { sections, numbers, annexNumbers, placeholders };
}

/** Раздел, в который попадает позиция в тексте (для пунктов внутри главы добавляется название главы). */
export function sectionAt(st: Structure, pos: number): Section | null {
  let found: Section | null = null;
  for (const s of st.sections) {
    if (s.start <= pos && pos < s.end) found = s;
    if (s.start > pos) break;
  }
  return found;
}

export function labelAt(st: Structure, pos: number): string | null {
  const s = sectionAt(st, pos);
  if (!s) return null;
  if (s.kind === "clause" && s.chapter) {
    const ch = st.sections.find((x) => x.id === s.chapter);
    // в приложении метка главы уже содержит «N-илова», второй раз её не повторяем
    if (ch) return `${ch.label}, ${s.scope !== "main" ? `${s.number}-${s.unit ?? "банд"}` : s.label}`;
  }
  return s.label;
}

/** Компактная карта для модели: она знает, где что находится, и может назвать раздел по id. */
export function mapForAi(st: Structure): string {
  const lines: string[] = [];
  for (const s of st.sections.slice(0, 150)) {
    const indent = s.kind === "clause" ? "  " : "";
    lines.push(`${indent}[${s.id}] ${s.label}${s.title ? ": " + s.title : ""}`);
  }
  return lines.join("\n");
}

export type CodeFinding = {
  severity: "critical" | "major" | "minor" | "advice";
  quote: string | null;
  problem: string;
  explanation: string;
  section_label: string | null;
};

const ABL: Record<string, string> = { банд: "банддан", модда: "моддадан", боб: "бобдан" };

const NEAR_OTHER_ACT = /(қонун|қарор|фармон|кодекс|буйруқ|низом|регламент|ҳужжат|закон|постановлени|приказ|положени|указ)[\p{L}]*\s*(?:\(.{0,60}\))?\s*$/iu;

/** Проверки, не требующие модели: нумерация, висячие ссылки на пункты и приложения, незаполненные места. */
export function structureChecks(text: string, st: Structure = parseStructure(text)): CodeFinding[] {
  const out: CodeFinding[] = [];
  const quoteOf = (s: Section) => text.slice(s.start, s.end).split("\n")[0].trim().slice(0, 90);

  // 1. Нумерация пунктов и глав
  const groups = new Map<string, Section[]>();
  for (const s of st.sections) {
    if (s.kind === "clause") (groups.get(`c|${s.scope}`) ?? groups.set(`c|${s.scope}`, []).get(`c|${s.scope}`)!).push(s);
    if (s.kind === "chapter") (groups.get(`h|${s.scope}`) ?? groups.set(`h|${s.scope}`, []).get(`h|${s.scope}`)!).push(s);
  }
  for (const [key, list] of groups) {
    const noun = key.startsWith("c|") ? (list[0]?.unit ?? "банд") : "боб";
    let expected = 1;
    const seen = new Set<number>();
    const inAnnex = key.endsWith("|main") === false;
    for (const s of list) {
      const n = Number(s.number);
      if (!Number.isFinite(n)) continue;
      // В приложениях (формы, таблицы, анкеты) нумерация законно начинается заново: «1» после «5» — новый список, а не ошибка
      if (inAnnex && n === 1 && expected > 2) {
        seen.clear();
        seen.add(1);
        expected = 2;
        continue;
      }
      if (seen.has(n)) {
        out.push({ severity: "major", quote: quoteOf(s), problem: `${n}-${noun} икки марта такрорланган`, explanation: "Рақамлар такрорланмаслиги керак: ҳаволалар чалкашиб кетади.", section_label: labelAt(st, s.start) });
      } else if (n > expected) {
        const miss = Array.from({ length: Math.min(n - expected, 5) }, (_, i) => expected + i).join(", ");
        out.push({ severity: "major", quote: quoteOf(s), problem: expected === 1 ? `Рақамлаш 1-${noun}дан эмас, ${n}-${noun}дан бошланган` : `Рақамлаш узилган: ${expected - 1}-${ABL[noun]} кейин ${n}-${noun} келади`, explanation: `Тушиб қолган: ${miss}${n - expected > 5 ? "…" : ""}. Рақамни тузатинг ёки йўқ бўлган ${noun}ни қўшинг.`, section_label: labelAt(st, s.start) });
        expected = n + 1;
      } else if (n < expected) {
        out.push({ severity: "major", quote: quoteOf(s), problem: `Рақамлаш тартиби бузилган: ${n}-${noun} ${expected - 1}-${ABL[noun]} кейин келган`, explanation: "Рақамлар кетма-кет ўсиб бориши керак.", section_label: labelAt(st, s.start) });
        expected = n + 1;
      } else {
        expected = n + 1;
      }
      seen.add(n);
    }
  }

  // нумерация внутри приложений часто сложная (формы, таблицы): это только повод посмотреть, а не «Муҳим»
  for (const f of out) if (/илова,/u.test(f.section_label ?? "") && f.severity === "major") f.severity = "minor";

  // 2. Ссылки на пункты, которых нет (учитываем подпункты и нумерацию приложений)
  const all = new Set<string>();
  for (const set of st.numbers.values()) for (const x of set) all.add(x);
  const flagged = new Set<string>();
  const isArt = st.sections.some((x) => x.unit === "модда");
  const refRe = isArt
    ? /(\d{1,3})-\s?модда[\p{L}]*()/giu
    : /(\d{1,3}(?:\.\d{1,3})*)-\s?банд[\p{L}]*|(?:пункт[\p{L}]*|п\.)\s*(\d{1,3}(?:\.\d{1,3})*)/giu;
  const refNoun = isArt ? "модда" : "банд";
  for (const m of text.matchAll(refRe)) {
    const n = m[1] ?? m[2];
    if (!n || all.has(n) || flagged.has(n)) continue;
    const idx = m.index ?? 0;
    const before = text.slice(Math.max(0, idx - 70), idx);
    if (NEAR_OTHER_ACT.test(before) && !/ушбу\s*[\p{L}]*\s*$/iu.test(before)) continue; // «… Қонуннинг 14-банди»: ссылка на другой акт
    flagged.add(n);
    out.push({
      severity: "major",
      quote: m[0],
      problem: isArt ? `${n}-моддага ҳавола бор, лекин лойиҳада бундай модда йўқ` : `${n}-бандга ҳавола бор, лекин лойиҳада бундай рақамли банд йўқ`,
      explanation: `Агар бу бошқа ҳужжатга ҳавола бўлса, изоҳни эътиборга олманг. Акс ҳолда ${refNoun} рақамини тузатинг ёки ${refNoun}ни қўшинг.`,
      section_label: labelAt(st, idx),
    });
  }

  // 3. Ссылки на приложения
  const annexRefRe = /(\d{1,2})-\s?илова[\p{L}]*/giu;
  const flaggedAnnex = new Set<string>();
  for (const m of text.matchAll(annexRefRe)) {
    const n = m[1];
    const idx = m.index ?? 0;
    if (st.annexNumbers.has(n) || flaggedAnnex.has(n)) continue;
    // заголовок самого приложения («… буйруғига 1-илова») не ссылка
    const lineStart = text.lastIndexOf("\n", idx) + 1;
    const lineEnd = text.indexOf("\n", idx);
    if (/илова\s*$/i.test(text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd).trim())) continue;
    flaggedAnnex.add(n);
    out.push({
      severity: st.annexNumbers.size ? "major" : "advice",
      quote: m[0],
      problem: `${n}-иловага ҳавола бор, лекин лойиҳада бундай илова йўқ`,
      explanation: st.annexNumbers.size ? "Бошқа иловалар бор, шунинг учун рақамни текширинг." : "Илова алоҳида файл бўлса, шу ҳолича қолдиринг. Акс ҳолда уни лойиҳага қўшинг.",
      section_label: labelAt(st, idx),
    });
  }

  // 4. Незаполненные места
  if (st.placeholders.length) {
    const labels = [...new Set(st.placeholders.map((p) => labelAt(st, p.pos)).filter(Boolean) as string[])];
    out.push({
      severity: "minor",
      quote: st.placeholders[0].text,
      problem: `Лойиҳада ${st.placeholders.length} та тўлдирилмаган жой [ … ] бор`,
      explanation: `Бўлимлар: ${labels.slice(0, 12).join("; ")}${labels.length > 12 ? "…" : ""}. Расмийлаштиришдан олдин уларни тўлдиринг.`,
      section_label: labels[0] ?? null,
    });
  }
  return out;
}
