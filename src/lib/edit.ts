/**
 * Тузилмани сақлаган ҳолда таҳрирлаш: банд/боб/илова қўшиш, ўчириш, жойини алмаштириш, бўлимни алмаштириш.
 * Ҳар бир амалдан кейин рақамлар дастур томонидан қайта қўйилади, матндаги «N-банд», «пункт N», «N-илова», «N-боб»
 * ҳаволалари эса янги рақамларга ўтказилади. Ўчирилган бандга ҳавола «[?]» билан белгиланади (жимгина адашмасин).
 * Модуль соф (база ва сервер керак эмас): браузерда ҳам, тестда ҳам ишлайди.
 */
import { parseStructure, type SectionKind } from "./structure";

type BKind = SectionKind | "tail";
type Block = {
  kind: BKind;
  text: string;
  /** Таҳрирдан олдинги рақамлаш майдони ва рақами (ҳаволаларни ўтказиш учун); янги блокда рақам йўқ */
  oldScope: string;
  oldNum: string | null;
  /** Янги блок (унинг ичидаги ҳаволалар таҳрир бошидаги рақамлашга нисбатан ёзилган) */
  fresh?: boolean;
};

export type EditResult = {
  content: string;
  /** Фойдаланувчига кўрсатиладиган изоҳлар (қайси ҳаволалар ўзгарди, нима қолди) */
  notes: string[];
  /** Ўзгарган бўлим бошланадиган жой (матнда кўрсатиш учун) */
  focus: number;
  ok: boolean;
  error?: string;
};

const SUB_ITEM = /^\s*(?:[а-яёўқғҳa-z]|\d{1,2})\)\s|^\s*[—–-]\s|^\s*\d{1,3}(?:\.\d{1,3})+[.)]?\s/iu;
const NEAR_OTHER_ACT = /(қонун|қарор|фармон|кодекс|буйруқ|низом|регламент|ҳужжат|закон|постановлени|приказ|положени|указ)[\p{L}]*\s*(?:\(.{0,60}\))?\s*$/iu;

/** Матнни блокларга бўлади. Охирги асосий банддан кейинги имзо/эслатмалар алоҳида «dum» блок бўлади. */
let SEP = "\n\n";
function toBlocks(content: string): Block[] {
  SEP = content.includes("\n\n") ? "\n\n" : "\n"; // ҳужжат абзацларни қандай ажратган бўлса, шундай қоламиз
  const st = parseStructure(content);
  const blocks: Block[] = st.sections.map((s) => ({
    kind: s.kind,
    text: content.slice(s.start, s.end),
    oldScope: s.scope,
    oldNum: s.number,
  }));
  // «dum»: охирги асосий банддан кейинги банд бўлмаган сатрлар
  let lastMain = -1;
  blocks.forEach((b, i) => { if (b.kind === "clause" && b.oldScope === "main") lastMain = i; });
  if (lastMain >= 0) {
    const b = blocks[lastMain];
    const lines = b.text.split("\n");
    let cut = -1;
    let off = 0;
    for (let k = 0; k < lines.length; k++) {
      if (k > 0 && lines[k].trim() && !SUB_ITEM.test(lines[k])) { cut = off; break; }
      off += lines[k].length + 1;
    }
    if (cut > 0 && b.text.slice(cut).trim()) {
      const tail = b.text.slice(cut);
      b.text = b.text.slice(0, cut);
      blocks.splice(lastMain + 1, 0, { kind: "tail", text: tail, oldScope: "main", oldNum: null });
    }
  }
  return blocks;
}

function unitEnd(blocks: Block[], i: number): number {
  const k = blocks[i].kind;
  if (k === "clause" || k === "preamble" || k === "tail") return i + 1;
  let j = i + 1;
  while (j < blocks.length) {
    const kk = blocks[j].kind;
    if (kk === "annex" || kk === "tail") break;
    if (k === "chapter" && kk === "chapter") break;
    j++;
  }
  return j;
}

/** Рақамларни қайта қўйиш + ҳаволаларни ўтказиш. */
function assemble(blocks: Block[], deleted: Set<string>, focusIdx: number): EditResult {
  const notes: string[] = [];
  // 1. Янги рақамлар
  const clauseMap = new Map<string, Map<string, string>>();
  const chapterMap = new Map<string, Map<string, string>>();
  const annexMap = new Map<string, string>();
  const newNums: (string | null)[] = [];
  let chap = 0, clause = 0, annex = 0;
  const put = (m: Map<string, Map<string, string>>, scope: string, from: string | null, to: string) => {
    if (from === null) return;
    const inner = m.get(scope) ?? m.set(scope, new Map()).get(scope)!;
    if (!inner.has(from)) inner.set(from, to);
  };
  for (const b of blocks) {
    if (b.kind === "chapter") { chap++; newNums.push(String(chap)); put(chapterMap, b.oldScope, b.oldNum, String(chap)); }
    else if (b.kind === "clause") { clause++; newNums.push(String(clause)); put(clauseMap, b.oldScope, b.oldNum, String(clause)); }
    else if (b.kind === "annex") {
      annex++; chap = 0; clause = 0; newNums.push(String(annex));
      if (b.oldNum !== null && !annexMap.has(b.oldNum)) annexMap.set(b.oldNum, String(annex));
    } else newNums.push(null);
  }

  let changed = 0;
  const dangling = new Set<string>();

  const remap = (text: string, scope: string): string => {
    const cl = clauseMap.get(scope);
    const ch = chapterMap.get(scope);
    const apply = (full: string, idx: number, whole: string, fn: () => string | null | undefined): string => {
      const before = whole.slice(Math.max(0, idx - 70), idx);
      if (NEAR_OTHER_ACT.test(before) && !/ушбу\s*[\p{L}]*\s*$/iu.test(before)) return full; // бошқа ҳужжатга ҳавола
      const r = fn();
      return r ?? full;
    };
    // N-банд, N.M-банд
    text = text.replace(/(\d{1,3}(?:\.\d{1,3})*)(-\s?банд[\p{L}]*)/giu, (full, n: string, rest: string, idx: number, whole: string) =>
      apply(full, idx, whole, () => {
        const parts = n.split(".");
        const to = cl?.get(parts[0]);
        if (to !== undefined) { if (to !== parts[0]) changed++; return [to, ...parts.slice(1)].join(".") + rest; }
        if (deleted.has(`c|${scope}|${parts[0]}`)) { dangling.add(`${n}-банд`); return "[?]" + rest; }
        return null;
      }),
    );
    // пункт N, п. N
    text = text.replace(/((?:пункт[\p{L}]*|п\.)\s*)(\d{1,3}(?:\.\d{1,3})*)/giu, (full, pre: string, n: string, idx: number, whole: string) =>
      apply(full, idx, whole, () => {
        const parts = n.split(".");
        const to = cl?.get(parts[0]);
        if (to !== undefined) { if (to !== parts[0]) changed++; return pre + [to, ...parts.slice(1)].join("."); }
        if (deleted.has(`c|${scope}|${parts[0]}`)) { dangling.add(`${n}-банд`); return pre + "[?]"; }
        return null;
      }),
    );
    // N-илова
    text = text.replace(/(\d{1,2})(-\s?илова[\p{L}]*)/giu, (full, n: string, rest: string, idx: number, whole: string) =>
      apply(full, idx, whole, () => {
        const to = annexMap.get(n);
        if (to !== undefined) { if (to !== n) changed++; return to + rest; }
        if (deleted.has(`a|${n}`)) { dangling.add(`${n}-илова`); return "[?]" + rest; }
        return null;
      }),
    );
    // N-боб
    text = text.replace(/(\d{1,3})(-\s?боб[\p{L}]*)/giu, (full, n: string, rest: string, idx: number, whole: string) =>
      apply(full, idx, whole, () => {
        const to = ch?.get(n);
        if (to !== undefined) { if (to !== n) changed++; return to + rest; }
        if (deleted.has(`h|${scope}|${n}`)) { dangling.add(`${n}-боб`); return "[?]" + rest; }
        return null;
      }),
    );
    return text;
  };

  // 2. Ҳар бир блокнинг сарлавҳа рақами ва ичидаги ҳаволалар
  let out = "";
  let focus = 0;
  blocks.forEach((b, i) => {
    const nn = newNums[i];
    const lines = b.text.split("\n");
    for (let k = 0; k < lines.length; k++) {
      let line = lines[k];
      let isHead = false;
      if (k === 0 && nn !== null) {
        if (b.kind === "clause") {
          line = /^(\s*)\d{1,3}([.)])(\s+)/.test(line) ? line.replace(/^(\s*)\d{1,3}([.)])(\s+)/, `$1${nn}$2$3`) : line;
        } else if (b.kind === "chapter") {
          isHead = true;
          line = line.replace(/^(\s*)\d+(?=[-\s.]*(?:боб|bob|глава|бўлим|bo'lim|раздел))/iu, `$1${nn}`);
        } else if (b.kind === "annex") {
          isHead = true;
          if (/^\s*\d+[-\s]*(?:илова|ilova|приложение)/iu.test(line)) line = line.replace(/^(\s*)\d+/, `$1${nn}`);
          else if (/\d+[-\s]*(?:илова|ilova|приложение)\s*$/iu.test(line)) line = line.replace(/(\d+)([-\s]*(?:илова|ilova|приложение)\s*)$/iu, `${nn}$2`);
        }
      } else if (b.kind === "clause" && b.oldNum !== null && nn !== null) {
        // «3.2» кўринишидаги кичик бандлар ота-банд рақамини олади
        const m = line.match(/^(\s*)(\d{1,3})((?:\.\d{1,3})+)([.)]?\s)/);
        if (m && m[2] === b.oldNum) line = line.replace(/^(\s*)\d{1,3}/, `$1${nn}`);
      }
      lines[k] = isHead ? line : remap(line, b.oldScope);
    }
    const text = lines.join("\n");
    if (i === focusIdx) focus = out.length;
    out += text;
    if (i < blocks.length - 1 && !/\n\s*$/.test(text)) out += SEP;
  });

  if (changed > 0) notes.push(`${changed} та ҳавола янги рақамларга ўтказилди.`);
  if (dangling.size > 0) notes.push(`Ўчирилган бўлимларга ҳаволалар «[?]» билан белгиланди: ${[...dangling].join(", ")}. Уларни тузатинг.`);
  return { content: out, notes, focus, ok: true };
}

const fail = (content: string, error: string): EditResult => ({ content, notes: [], focus: 0, ok: false, error });

const findIdx = (content: string, blocks: Block[], id: string): number => {
  const si = parseStructure(content).sections.findIndex((x) => x.id === id);
  if (si < 0) return -1;
  let seen = -1;
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].kind === "tail") continue;
    if (++seen === si) return i;
  }
  return -1;
};

/** Бўлим матнини алмаштириш (фойдаланувчи таҳрири). Рақам ўзгартирилган бўлса, ҳаммаси қайта тартибга келтирилади. */
export function replaceSection(content: string, id: string, newText: string): EditResult {
  const blocks = toBlocks(content);
  const i = findIdx(content, blocks, id);
  if (i < 0) return fail(content, "Бўлим топилмади.");
  const old = blocks[i].text;
  const trail = old.match(/\s*$/)![0];
  blocks[i] = { ...blocks[i], text: newText.replace(/\s+$/, "") + (trail || SEP) };
  return assemble(blocks, new Set(), i);
}

export function deleteSection(content: string, id: string, opts: { keepChildren?: boolean } = {}): EditResult {
  const blocks = toBlocks(content);
  const i = findIdx(content, blocks, id);
  if (i < 0) return fail(content, "Бўлим топилмади.");
  const b = blocks[i];
  if (b.kind === "preamble" || b.kind === "tail") return fail(content, "Реквизитлар ва муқаддимани ўчириб бўлмайди: уни матнда таҳрир қилинг.");
  const end = b.kind === "chapter" && opts.keepChildren ? i + 1 : unitEnd(blocks, i);
  const removed = blocks.slice(i, end);
  const deleted = new Set<string>();
  for (const r of removed) {
    if (r.oldNum === null) continue;
    if (r.kind === "clause") deleted.add(`c|${r.oldScope}|${r.oldNum}`);
    else if (r.kind === "chapter") deleted.add(`h|${r.oldScope}|${r.oldNum}`);
    else if (r.kind === "annex") deleted.add(`a|${r.oldNum}`);
  }
  blocks.splice(i, end - i);
  // Охирги блокнинг охирида бўш қолмасин
  return assemble(blocks, deleted, Math.min(i, blocks.length - 1));
}

export type InsertKind = "clause" | "chapter" | "annex";

/** mode «here» — шу блокдан дарҳол кейин (бобдан кейин банд қўшилса, у шу бобнинг биринчи банди бўлади); «unit» — боб/иловани бутунлигича ўтказиб. */
export function insertAfter(content: string, id: string | null, kind: InsertKind, opts: { body?: string; mode?: "here" | "unit" } = {}): EditResult {
  const blocks = toBlocks(content);
  let at: number; // кейин қўшиладиган блок индекси
  if (kind === "annex") {
    at = blocks.length - 1; // илова ҳамиша ҳужжат охирига қўшилади (бандлар унга ўтиб кетмасин)
  } else if (id === null) {
    at = blocks.length > 0 && blocks[0].kind === "preamble" ? 0 : -1;
  } else {
    const i = findIdx(content, blocks, id);
    if (i < 0) return fail(content, "Бўлим топилмади.");
    at = (opts.mode ?? "here") === "unit" ? unitEnd(blocks, i) - 1 : i;
  }
  const prev = blocks[at];
  const body = (opts.body ?? "").trim();
  const text =
    kind === "clause" ? `0. ${body || "[банд матни]"}${SEP}`
    : kind === "chapter" ? `0-боб. ${body || "[боб номи]"}${SEP}`
    : `0-илова\n${body || "[илова номи]"}${SEP}`;
  const nb: Block = { kind, text, oldScope: prev ? prev.oldScope : "main", oldNum: null, fresh: true };
  if (at >= 0 && !/\n\s*$/.test(prev.text)) blocks[at] = { ...prev, text: prev.text + SEP };
  blocks.splice(at + 1, 0, nb);
  return assemble(blocks, new Set(), at + 1);
}

export function moveSection(content: string, id: string, dir: -1 | 1): EditResult {
  const blocks = toBlocks(content);
  const i = findIdx(content, blocks, id);
  if (i < 0) return fail(content, "Бўлим топилмади.");
  const b = blocks[i];
  if (b.kind === "preamble" || b.kind === "tail") return fail(content, "Бу бўлимни кўчириб бўлмайди.");
  const end = unitEnd(blocks, i);
  let moved: Block[];
  if (b.kind === "clause") {
    const j = i + dir;
    const nb = blocks[j];
    if (!nb || nb.kind === "annex" || nb.kind === "preamble" || nb.kind === "tail") return fail(content, dir < 0 ? "Бу — энг биринчи банд." : "Бу — охирги банд.");
    if (nb.kind === "chapter" && nb.oldScope !== b.oldScope) return fail(content, "Бандни иловага кўчириб бўлмайди.");
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    return assemble(ensureGaps(blocks), new Set(), j);
  }
  // боб/илова: қўшни шундай бутунлик билан алмашади
  if (dir < 0) {
    let s = -1;
    for (let k = i - 1; k >= 0; k--) {
      if (blocks[k].kind === b.kind && blocks[k].oldScope === b.oldScope && unitEnd(blocks, k) === i) { s = k; break; }
      if (blocks[k].kind === "annex" || blocks[k].kind === "preamble") break;
    }
    if (s < 0) return fail(content, "Юқорига кўчириб бўлмайди.");
    moved = blocks.splice(i, end - i);
    blocks.splice(s, 0, ...moved);
    return assemble(ensureGaps(blocks), new Set(), s);
  }
  if (end >= blocks.length || blocks[end].kind !== b.kind || (b.kind === "chapter" && blocks[end].oldScope !== b.oldScope)) return fail(content, "Пастга кўчириб бўлмайди.");
  const nEnd = unitEnd(blocks, end);
  const next = blocks.splice(end, nEnd - end);
  blocks.splice(i, 0, ...next);
  return assemble(ensureGaps(blocks), new Set(), i + next.length);
}

function ensureGaps(blocks: Block[]): Block[] {
  return blocks.map((b, i) => (i < blocks.length - 1 && !/\n\s*$/.test(b.text) ? { ...b, text: b.text + SEP } : b));
}

/** Фақат рақамларни тартибга келтириш (қўлда таҳрирдан кейин): тушиб қолган рақамлар тўлдирилади, ҳаволалар ўтказилади. */
export function renumberAll(content: string): EditResult {
  const blocks = toBlocks(content);
  return assemble(blocks, new Set(), 0);
}

/** Бўлимнинг ўзи ва нечта банд бирга ўчирилиши (тасдиқ сўрови учун). */
export function unitSize(content: string, id: string): { kind: SectionKind | "tail"; count: number } | null {
  const blocks = toBlocks(content);
  const i = findIdx(content, blocks, id);
  if (i < 0) return null;
  const end = unitEnd(blocks, i);
  return { kind: blocks[i].kind, count: blocks.slice(i, end).filter((b) => b.kind === "clause").length };
}

/** Бўлимнинг ҳозирги матни (таҳрир ойнаси учун). */
export function sectionText(content: string, id: string): string | null {
  const blocks = toBlocks(content);
  const i = findIdx(content, blocks, id);
  return i < 0 ? null : blocks[i].text.replace(/\s+$/, "");
}
