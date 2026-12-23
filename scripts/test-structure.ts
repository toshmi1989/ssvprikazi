import assert from "node:assert/strict";
import { parseStructure, structureChecks, labelAt, mapForAi } from "../src/lib/structure";
import { numberOutline } from "../src/lib/outline";

const doc = `Вазирнинг БУЙРУҒИ

Рентген кабинетлари тартибини тасдиқлаш тўғрисида

1-боб. Умумий қоидалар

1. Ушбу Тартиб талабларини бузганлик учун жавобгарлик белгиланади.
2. Ушбу Тартиб 5-банд ва 9-бандга мувофиқ қўлланилади. [орган номи]
3. Қонуннинг 14-банди бўйича ҳисобга олинади.

2-боб. Назорат

5. Назорат Давлат органи томонидан амалга оширилади.
5. Иккинчи бешинчи.
7. Охирги банд, 2-иловага қаранг.

Вазирнинг 2024 йил 3 январдаги 31-сон буйруғига 1-илова

1. Низомнинг биринчи банди.
1.1. Кичик банд.
2. Иккинчи.
`;

const st = parseStructure(doc);
const labels = st.sections.map((s) => s.label);
console.log(labels);
assert.ok(labels.includes("1-боб") && labels.includes("2-боб") && labels.includes("1-илова"));
assert.ok(st.sections.find((s) => s.id === "main-c3"));
assert.ok(st.sections.find((s) => s.id === "an1-c2"), "нумерация приложения отдельная");
assert.equal(st.sections.find((s) => s.kind === "preamble")?.start, 0);
// метка пункта внутри главы
const pos = doc.indexOf("Иккинчи бешинчи");
assert.equal(labelAt(st, pos), "2-боб, 5-банд");

const f = structureChecks(doc, st);
const probs = f.map((x) => x.problem);
console.log(probs);
assert.ok(probs.some((p) => /5-банд.*икки марта/.test(p)), "дубль 5");
assert.ok(probs.some((p) => /узилган: 3-банддан кейин 5-банд/.test(p)), "пропуск 4");
assert.ok(probs.some((p) => /9-бандга ҳавола/.test(p)), "висячая ссылка на 9");
assert.ok(!probs.some((p) => /14-бандга/.test(p)), "ссылка на другой акт (Қонуннинг 14-банди) не флагуется");
assert.ok(!probs.some((p) => /5-бандга ҳавола/.test(p)), "5 существует");
assert.ok(probs.some((p) => /2-иловага ҳавола/.test(p)), "нет 2-приложения");
assert.ok(!probs.some((p) => /1-иловага ҳавола/.test(p)), "заголовок 1-приложения не ссылка");
assert.ok(probs.some((p) => /тўлдирилмаган жой/.test(p)));
assert.ok(f.every((x) => x.quote === null || doc.includes(x.quote)), "цитаты дословны");
assert.ok(!probs.some((p) => /1.1/.test(p)));
assert.ok(mapForAi(st).includes("[main-c1]"));

// чистый документ без замечаний
const ok = parseStructure("БУЙРУҚ\n\n1. Биринчи банд.\n2. Иккинчи банд, 1-бандга мувофиқ.\n");
assert.deepEqual(structureChecks("БУЙРУҚ\n\n1. Биринчи банд.\n2. Иккинчи банд, 1-бандга мувофиқ.\n", ok), []);

// нумерация плана
const n = numberOutline([
  { kind: "preamble", title: "p", brief: "" }, { kind: "chapter", title: "a", brief: "" }, { kind: "clause", title: "c1", brief: "" },
  { kind: "clause", title: "c2", brief: "" }, { kind: "annex", title: "n", brief: "" }, { kind: "clause", title: "c3", brief: "" },
]);
assert.deepEqual(n.map((x) => x.num), ["", "1-боб", "1", "2", "1-илова", "1"]);

// Приложения: формы с повторяющейся нумерацией — не ошибка; метка не дублирует «N-илова»
{
  const doc = [
    "1. Асосий банд.", "2. Иккинчи банд.",
    "1-илова", "1. Шакл бир", "2. Шакл бир", "3. Шакл бир", "1. Шакл икки", "2. Шакл икки", "3. Шакл икки", "1. Шакл уч", "2. Шакл уч",
    "2-илова", "1-боб. Умумий", "1. А", "2. Б", "4. В",
  ].join("\n");
  const f = structureChecks(doc);
  assert.equal(f.filter((x) => /такрорланган/.test(x.problem)).length, 0, "формы в приложении не дают «такрорланган»: " + JSON.stringify(f.map((x) => x.problem)));
  const gap = f.find((x) => /узилган/.test(x.problem));
  assert.ok(gap, "реальный пропуск 2→4 найден");
  assert.equal(gap!.severity, "minor", "в приложении это не «Муҳим»");
  assert.equal(gap!.section_label, "2-илова, 1-боб, 4-банд", "метка без повтора «2-илова»: " + gap!.section_label);
}
{
  // нумерованные заметки ассистента ДО заголовка акта не должны давать «икки марта такрорланган»
  const doc = ["ТРАНСПЛАНТАЦИЯ", "Лойиҳадан олдин огоҳлантириш:", "1. Биринчи огоҳлантириш.", "2. Иккинчи огоҳлантириш.", "ЎЗБЕКИСТОН РЕСПУБЛИКАСИ СОҒЛИҚНИ САҚЛАШ ВАЗИРИНИНГ БУЙРУҒИ", "Муқаддима.", "1. Қуйидагилар белгилансин:", "2. Бажарилсин.", "3. Кучга киради."].join("\n");
  const f = structureChecks(doc);
  assert.equal(f.filter((x) => /такрорланган|узилган|тартиби бузилган/.test(x.problem)).length, 0, JSON.stringify(f.map((x) => x.problem)));
  const bad = ["БУЙРУҚ", "1. Биринчи.", "2. Иккинчи.", "1. Яна биринчи."].join("\n");
  assert.ok(structureChecks(bad).some((x) => /такрорланган/.test(x.problem)), "ҳақиқий дубль топилади");
}
{
  // қонун лойиҳаси: «N-модда.» бирлиги, моддалар ичидаги «1.» қисмлар банд эмас
  const law = ["ЎЗБЕКИСТОН РЕСПУБЛИКАСИНИНГ ҚОНУНИ", "Тест тўғрисида", "1-боб. Умумий қоидалар", "1-модда. Мақсад", "1. Биринчи қисм.", "2. Иккинчи қисм.", "2-модда. Тушунчалар", "1. Яна биринчи қисм, 7-моддага қаранг.", "2-модда. Такрор", "Фуқаролик кодексининг 14-моддасига мувофиқ."].join("\n");
  const st = parseStructure(law);
  assert.deepEqual(st.sections.filter((x) => x.kind === "clause").map((x) => x.label), ["1-модда", "2-модда", "2-модда"]);
  const f = structureChecks(law).map((x) => x.problem);
  assert.ok(f.some((p) => /2-модда икки марта/.test(p)), "модда дубли: " + f.join(" | "));
  assert.ok(f.some((p) => /7-моддага ҳавола/.test(p)), "ҳаволадаги йўқ модда");
  assert.ok(!f.some((p) => /14-модда/.test(p)), "бошқа ҳужжат моддасига ҳавола ҳисобланмайди");
  assert.ok(!f.some((p) => /банд/.test(p)), "банд сўзи ишлатилмайди: " + f.join(" | "));
}
console.log("структура: все проверки пройдены");
