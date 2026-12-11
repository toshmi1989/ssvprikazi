import assert from "node:assert/strict";
import { deleteSection, insertAfter, moveSection, renumberAll, replaceSection, sectionText, unitSize } from "../src/lib/edit";
import { parseStructure, structureChecks } from "../src/lib/structure";

const nums = (t: string) => parseStructure(t).sections.filter((s) => s.kind === "clause" && s.scope === "main").map((s) => s.number).join(",");
const heads = (t: string) => t.split("\n").filter((l) => /^\d+[.)]\s/.test(l)).map((l) => l.slice(0, 14));

const DOC = [
  "ФАРМОН",
  "Муқаддима матни.",
  "1. Қуйидагилар белгилансин:",
  "а) биринчи;",
  "б) иккинчи;",
  "2. Вазирлик 1-бандда кўрсатилган ишларни бажарсин.",
  "3. Молиялаштириш 2-банд ва 5-банд бўйича амалга оширилади. Қонуннинг 3-банди ҳисобга олинмасин.",
  "4. Назорат 3-иловада кўрсатилган тартибда.",
  "5. Фармон кучга киради.",
  "Ўзбекистон Республикасининг Президенти [Ф.И.Ш.]",
  "[Лойиҳага илова: материаллар]",
].join("\n");

// --- банд қўшиш: янги 3-банд, эскилари сурилади, ҳаволалар кетади, имзо охирида қолади
{
  const r = insertAfter(DOC, "main-c2", "clause", { body: "Янги банд матни." });
  assert.ok(r.ok);
  assert.equal(nums(r.content), "1,2,3,4,5,6");
  assert.match(r.content, /\n3\. Янги банд матни\./);
  assert.match(r.content, /\n4\. Молиялаштириш 2-банд ва 6-банд/, "5-бандга ҳавола 6 га ўтди");
  assert.match(r.content, /Қонуннинг 3-банди ҳисобга/, "бошқа ҳужжатга ҳавола тегилмайди");
  assert.match(r.content, /Вазирлик 1-бандда/, "олдинги ҳавола ўзгармайди");
  assert.ok(r.content.indexOf("Янги банд") < r.content.indexOf("Фармон кучга киради"));
  assert.ok(r.content.trimEnd().endsWith("[Лойиҳага илова: материаллар]"), "имзо ва эслатма охирида");
  assert.ok(r.content.indexOf("6. Фармон кучга киради") < r.content.indexOf("Президенти"));
  assert.equal(r.notes.length, 1);
  assert.ok(r.focus > 0 && r.content.slice(r.focus).startsWith("3. Янги"));
}

// --- охирги банддан кейин қўшиш: имзодан олдин
{
  const r = insertAfter(DOC, "main-c5", "clause", { body: "Охирги." });
  assert.equal(nums(r.content), "1,2,3,4,5,6");
  assert.ok(r.content.indexOf("6. Охирги.") < r.content.indexOf("Президенти"));
}

// --- ўчириш: 2-банд ўчирилса, унга ҳавола «[?]», кейингилар сурилади
{
  const r = deleteSection(DOC, "main-c2");
  assert.equal(nums(r.content), "1,2,3,4");
  assert.match(r.content, /\n2\. Молиялаштириш \[\?\]-банд ва 4-банд/, "ўчирилган бандга ҳавола белгиланди, 5→4");
  assert.ok(r.notes.some((n) => n.includes("2-банд")));
  assert.equal(r.content.includes("Вазирлик 1-бандда"), false, "2-банд матни йўқ");
  assert.match(r.content, /Президенти/);
}

// --- 1-банд ўчирилса, ичидаги а), б) ҳам кетади
{
  const r = deleteSection(DOC, "main-c1");
  assert.equal(r.content.includes("биринчи"), false);
  assert.match(r.content, /\n1\. Вазирлик \[\?\]-бандда/);
}

// --- жойини алмаштириш: 2 ва 3 ўрин алмашади, ҳаволалар ортидан боради
{
  const r = moveSection(DOC, "main-c2", 1);
  assert.ok(r.ok);
  assert.match(r.content, /\n2\. Молиялаштириш 3-банд ва 5-банд/, "2-банд эндиги 3");
  assert.match(r.content, /\n3\. Вазирлик 1-бандда/);
  assert.equal(moveSection(DOC, "main-c1", -1).ok, false, "энг биринчи бандни юқорига суриб бўлмайди");
  assert.equal(moveSection(DOC, "main-c5", 1).ok, false, "охирги бандни имзодан ўтказиб бўлмайди");
}

// --- бўлимни алмаштириш: рақам нотўғри ёзилса ҳам тузатилади
{
  const r = replaceSection(DOC, "main-c3", "9. Янги молиялаштириш матни 1-банд бўйича.");
  assert.equal(nums(r.content), "1,2,3,4,5");
  assert.match(r.content, /\n3\. Янги молиялаштириш/);
  assert.ok(r.content.includes("Президенти"));
  assert.equal(sectionText(DOC, "main-c1")?.split("\n").length, 3);
}

// --- рақамларни тартибга келтириш: тирналган рақамлар
{
  const gap = "1. Бир.\n2. Икки.\n4. Тўрт, 2-бандга қаранг, 4-банд.\n7. Етти, 4-бандда.";
  const r = renumberAll(gap);
  assert.equal(nums(r.content), "1,2,3,4");
  assert.match(r.content, /\n3\. Тўрт, 2-бандга қаранг, 3-банд\./);
  assert.match(r.content, /\n4\. Етти, 3-бандда\./);
  assert.equal(structureChecks(r.content).filter((f) => /узилган|дан эмас/.test(f.problem)).length, 0);
}

// --- боблар: қўшиш, бутунлигича ўчириш, жойини алмаштириш
const CH = [
  "Муқаддима.",
  "1-боб. Умумий қоидалар",
  "1. Биринчи банд.",
  "2. Иккинчи банд, 4-бандга қаранг, 2-бобда.",
  "2-боб. Тартиб",
  "3. Учинчи банд.",
  "4. Тўртинчи банд, 1-банд ва 2-боб бўйича.",
  "Имзо [Ф.И.Ш.]",
].join("\n");
{
  const u = unitSize(CH, "main-ch1");
  assert.deepEqual(u, { kind: "chapter", count: 2 });
  const d = deleteSection(CH, "main-ch1");
  assert.match(d.content, /^Муқаддима\.\n\n?1-боб\. Тартиб\n1\. Учинчи/);
  assert.equal(nums(d.content), "1,2");
  assert.match(d.content, /\n2\. Тўртинчи банд, \[\?\]-банд ва 1-боб/);
  const k = deleteSection(CH, "main-ch1", { keepChildren: true });
  assert.equal(nums(k.content), "1,2,3,4", "фақат боб сарлавҳаси ўчди, бандлар қолди");
  const m = moveSection(CH, "main-ch2", -1);
  assert.ok(m.ok);
  assert.match(m.content, /1-боб\. Тартиб\n1\. Учинчи банд\./);
  assert.match(m.content, /2-боб\. Умумий қоидалар\n3\. Биринчи/);
  assert.ok(m.content.includes("Имзо [Ф.И.Ш.]"));
  const a = insertAfter(CH, "main-c2", "chapter", { body: "Янги боб" });
  assert.match(a.content, /\n2-боб\. Янги боб\n3-боб\. Тартиб/, "ҳужжатда бўш сатр йўқ бўлса, қўшилмайди");
  assert.match(a.content, /\n3-боб\. Тартиб\n/);
  assert.match(a.content, /3-бобда/, "эски 2-бобга ҳавола 3 га ўтди");
    assert.match(a.content, /1-банд ва 3-боб бўйича/);
}

// --- илова қўшиш ҳамиша охирга; иловага ҳавола; иловадаги нумерация алоҳида
{
  const r = insertAfter(DOC, "main-c1", "annex", { body: "Низом" });
  assert.match(r.content, /Президенти[^\n]*\n[^\n]*\n+1-илова\nНизом\n/, "илова имзодан кейин, охирда");
  const ap = insertAfter(r.content, "an1", "clause", { body: "Иловадаги банд." });
  const st = parseStructure(ap.content);
  assert.equal(st.sections.filter((s) => s.scope === "an1" && s.kind === "clause").length, 1);
  assert.equal(nums(ap.content), "1,2,3,4,5", "асосий бандлар ўзгармайди");
  assert.match(ap.content, /1-илова\nНизом\n\n?1\. Иловадаги банд\./);
  // 3-иловага ҳавола (бор-йўқ эмас) тегилмайди, ўчирилган иловага ҳавола белгиланади
  const withRef = ap.content.replace("4. Назорат 3-иловада", "4. Назорат 1-иловада");
  const del = deleteSection(withRef, "an1");
  assert.match(del.content, /\[\?\]-иловада/);
  assert.equal(del.content.includes("Низом"), false);
  assert.ok(del.content.includes("Президенти"));
}

// --- кичик бандлар (3.2) ота-банд билан бирга суриладилар
{
  const t = "1. Бир.\n2. Икки:\n2.1. Биринчи кичик, 2.2-бандга қаранг.\n2.2. Иккинчи кичик.\n3. Уч.";
  const r = insertAfter(t, "main-c1", "clause", { body: "Янги." });
  assert.match(r.content, /\n3\. Икки:\n3\.1\. Биринчи кичик, 3\.2-бандга қаранг\.\n3\.2\. Иккинчи кичик\.\n4\. Уч\./);
}

// --- ҳар қандай амалдан кейин тузилма текширувидан рақамлаш хатоси чиқмаслиги керак
{
  let t = DOC;
  for (const op of [
    () => insertAfter(t, "main-c1", "clause", { body: "А." }),
    () => insertAfter(t, "main-c3", "chapter", { body: "Б" }),
    () => deleteSection(t, "main-c2"),
    () => moveSection(t, "main-c4", -1),
  ]) {
    const r = op();
    assert.ok(r.ok);
    t = r.content;
    assert.equal(structureChecks(t).filter((f) => /узилган|такрорланган|тартиби бузилган|дан эмас/.test(f.problem)).length, 0, t);
  }
}

console.log("таҳрир: все проверки пройдены");
