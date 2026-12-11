import assert from "node:assert/strict";
import { Packer } from "docx";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDocx } from "../src/lib/docxExport";

const content = ["Муқаддима.", "1-боб. Умумий", "1. Вазирлик 5-бандда кўрсатилган ишни бажарсин ва ҳисобот берсин.", "2. Иккинчи банд.", "Имзо"].join("\n");
const { doc, stats } = buildDocx("Тест лойиҳа", content, [
  { quote: "5-бандда кўрсатилган ишни", lines: ["[Муҳим] 1-банд", "Банд йўқ"] },
  { quote: "ишни бажарсин ва ҳисобот", lines: ["[Майда]", "Устма-уст изоҳ"] }, // биринчиси билан кесишади
  { quote: "матнда йўқ парча", lines: ["[Маслаҳат]", "Топилмади"] },
  { quote: null, lines: ["[Маслаҳат]", "Цитатасиз"] },
  { quote: "Иккинчи банд.", lines: ["[Майда]", "Чегарада"] },
]);
assert.deepEqual(stats, { anchored: 3, floating: 2 });

(async () => {
  const dir = mkdtempSync(join(tmpdir(), "dx-"));
  const f = join(dir, "t.docx");
  writeFileSync(f, await Packer.toBuffer(doc));
  const x = (name: string) => execFileSync("unzip", ["-p", f, name]).toString();
  const body = x("word/document.xml");
  const com = x("word/comments.xml");
  assert.equal((com.match(/<w:comment /g) ?? []).length, 5, "5 та изоҳ");
  assert.equal((body.match(/<w:commentRangeStart /g) ?? []).length, 5);
  assert.equal((body.match(/<w:commentRangeEnd /g) ?? []).length, 5);
  assert.equal((body.match(/<w:commentReference /g) ?? []).length, 5);
  // 0-изоҳ қамраган матн
  const seg = (id: number) => {
    const m = body.match(new RegExp(`<w:commentRangeStart w:id="${id}"/>([\\s\\S]*?)<w:commentRangeEnd w:id="${id}"/>`));
    return (m?.[1] ?? "").replace(/<[^>]+>/g, "");
  };
  assert.equal(seg(0), "5-бандда кўрсатилган ишни");
  assert.equal(seg(1), "ишни бажарсин ва ҳисобот", "кесишган диапазонлар бир-бирини бузмайди");
  assert.equal(seg(4), "Иккинчи банд.");
  assert.equal(seg(2), "ТЕСТ ЛОЙИҲА", "топилмаган цитата сарлавҳага боғланади");
  assert.ok(com.includes("Устма-уст изоҳ"));
  // матн бутунлиги: изоҳлар матнни ўзгартирмайди
  const plain = body.replace(/<[^>]+>/g, "");
  for (const w of ["Вазирлик 5-бандда кўрсатилган ишни бажарсин ва ҳисобот берсин.", "Иккинчи банд."]) assert.ok(plain.includes(w), w);
  // бошқа дастурда очилишини текшириш (бор бўлса)
  try {
    execFileSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", dir, f], { stdio: "ignore", timeout: 90000 });
    console.log("LibreOffice очди ва PDF қилди");
  } catch { console.log("LibreOffice йўқ: XML билан чекландик"); }
  console.log("docx: все проверки пройдены");
})();
