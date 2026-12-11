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
console.log("структура: все проверки пройдены");
