import assert from "node:assert/strict";
import JSZip from "jszip";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, AlignmentType } from "docx";
import { annotateDocx } from "../src/lib/docxAnnotate";

const cell = (t: string, w = 3000) => new TableCell({ width: { size: w, type: WidthType.DXA }, children: [new Paragraph(t)] });

(async () => {
  const src = new Document({
    sections: [{
      children: [
        new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "БУЙРУҚ ЛОЙИҲАСИ", bold: true })] }),
        // цитата учта югуришга тарқалган: қалин қисм ўртада
        new Paragraph({ children: [new TextRun("Вазирлик "), new TextRun({ text: "5-бандда кўрсатилган", bold: true }), new TextRun(" ишни бажарсин & ҳисобот <берсин>.")] }),
        new Table({ width: { size: 6000, type: WidthType.DXA }, rows: [
          new TableRow({ children: [cell("№"), cell("Кўрсаткич")] }),
          new TableRow({ children: [cell("1"), cell("Балл = (меъёр − етишмайдиган) / меъёр × 100")] }),
          new TableRow({ children: [cell("2"), cell("Муҳим лавозимлар: оилавий шифокор")] }),
        ] }),
        new Paragraph("Охирги абзац."),
      ],
    }],
  });
  const orig = await Packer.toBuffer(src);
  const oz = await JSZip.loadAsync(orig);
  const origDoc = await oz.file("word/document.xml")!.async("string");

  const comments = [
    { quote: "5-бандда кўрсатилган ишни бажарсин", lines: ["[Муҳим] Банд йўқ", "Иккинчи сатр & <тег>"] }, // югуришлар чегарасидан ўтади
    { quote: "Балл = (меъёр − етишмайдиган)", lines: ["[Майда] Жадвал катаги"] },
    { quote: "Муҳим   лавозимлар:\nоилавий", lines: ["[Маслаҳат] Бўш жойлар фарқи"] }, // жойлар фарқли, абзацдан ошади
    { quote: "бундай матн йўқ", lines: ["[Маслаҳат] Топилмади"] },
    { quote: null, lines: ["[Маслаҳат] Цитатасиз"] },
  ];
  const { buf, stats } = await annotateDocx(orig, comments);
  assert.deepEqual(stats, { anchored: 3, floating: 2 });

  const z = await JSZip.loadAsync(buf);
  const doc = await z.file("word/document.xml")!.async("string");
  const com = await z.file("word/comments.xml")!.async("string");
  // жадвал ва тузилма бутун
  assert.equal((doc.match(/<w:tbl>/g) ?? []).length, 1, "жадвал сақланди");
  assert.equal((doc.match(/<w:tr[ >]/g) ?? []).length, (origDoc.match(/<w:tr[ >]/g) ?? []).length, "қаторлар сони бир хил");
  assert.equal((doc.match(/<w:tc>/g) ?? []).length, (origDoc.match(/<w:tc>/g) ?? []).length, "катаклар сони бир хил");
  // матн ўзгармаган
  const plain = (x: string) => x.replace(/<w:commentReference[^>]*\/>/g, "").replace(/<[^>]+>/g, "");
  assert.equal(plain(doc), plain(origDoc), "матн бутунлигича");
  // изоҳлар
  assert.equal((com.match(/<w:comment /g) ?? []).length, 5);
  assert.equal((doc.match(/<w:commentRangeStart /g) ?? []).length, 5);
  assert.equal((doc.match(/<w:commentRangeEnd /g) ?? []).length, 5);
  assert.equal((doc.match(/<w:commentReference /g) ?? []).length, 5);
  const seg = (id: number) => (doc.match(new RegExp(`<w:commentRangeStart w:id="${id}"/>([\\s\\S]*?)<w:commentRangeEnd w:id="${id}"/>`))?.[1] ?? "").replace(/<[^>]+>/g, "");
  assert.equal(seg(0), "5-бандда кўрсатилган ишни бажарсин");
  assert.equal(seg(1), "Балл = (меъёр − етишмайдиган)");
  assert.equal(seg(2), "Муҳим лавозимлар:", "бўш жойлар фарқи ва абзацдан ошган цитата: биринчи қисмига");
  assert.equal(seg(3), "БУЙРУҚ ЛОЙИҲАСИ", "топилмаган — биринчи абзацга");
  assert.ok(com.includes("Иккинчи сатр &amp; &lt;тег&gt;"), "махсус белгилар ҳимояланган");
  assert.ok((await z.file("[Content_Types].xml")!.async("string")).includes("/word/comments.xml"));
  assert.ok((await z.file("word/_rels/document.xml.rels")!.async("string")).includes("comments.xml"));

  // иккинчи марта: мавжуд изоҳларга қўшилади, id такрорланмайди
  const again = await annotateDocx(buf, [{ quote: "Охирги абзац.", lines: ["[Майда] Яна"] }]);
  const z2 = await JSZip.loadAsync(again.buf);
  const ids = [...(await z2.file("word/comments.xml")!.async("string")).matchAll(/<w:comment [^>]*w:id="(\d+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ["0", "1", "2", "3", "4", "5"]);

  // бошқа дастурда очилиши ва жадвал сақланиши
  const dir = mkdtempSync(join(tmpdir(), "an-"));
  writeFileSync(join(dir, "a.docx"), buf);
  try {
    execFileSync("soffice", ["--headless", "--convert-to", "odt", "--outdir", dir, join(dir, "a.docx")], { stdio: "ignore", timeout: 90000 });
    const odt = execFileSync("unzip", ["-p", join(dir, "a.odt"), "content.xml"]).toString();
    assert.equal((odt.match(/<table:table /g) ?? []).length, 1, "LibreOffice жадвални кўряпти");
    assert.equal((odt.match(/<office:annotation /g) ?? []).length, 5, "LibreOffice 5 та изоҳни кўряпти");
    console.log("LibreOffice: жадвал ва изоҳлар жойида");
  } catch (e) {
    if ((e as Error).name === "AssertionError") throw e;
    console.log("LibreOffice йўқ: XML билан чекландик");
  }
  console.log("annotate: все проверки пройдены");
})();
