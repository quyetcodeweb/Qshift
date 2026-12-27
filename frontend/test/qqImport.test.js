import test from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { importText, extractPdf } from "../src/utils/qqImport.js";

test("QQ imports editable Word paragraphs, without embedded content or markup", async () => {
  const data = zipSync({
    "word/document.xml": strToU8('<w:document xmlns:w="urn:test"><w:body><w:p><w:r><w:t>Ca </w:t></w:r>' +
      '<w:r><w:t>sáng &amp; tối</w:t></w:r></w:p><w:p><w:r><w:t>Đồng phục</w:t></w:r></w:p></w:body></w:document>'),
    "word/comments.xml": strToU8("private notes"),
  });
  assert.deepEqual(await importText(new File([data], "Hướng dẫn.docx")),
    { title: "Hướng dẫn", body: "Ca sáng & tối\nĐồng phục" });
});

test("QQ preserves Markdown and rejects scans, invalid formats and oversized text", async () => {
  const md = "## Chấm công\nChọn ca.";
  assert.equal((await importText(new File([md], "guide.md"))).body, md);
  await assert.rejects(importText(new File([" "], "empty.txt")), /Không tìm thấy chữ/);
  await assert.rejects(importText(new File(["x"], "fake.docx")), /Không đọc được/);
  await assert.rejects(importText(new File(["x"], "other.exe")), /Chọn PDF/);
  await assert.rejects(importText(new File(["x".repeat(60001)], "long.txt")), /60.000/);
});

test("PDF text extraction runs against a one-page PDF", async () => {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const commands = "BT /F1 12 Tf 20 100 Td (Qshift Guide) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + commands.length + " >>\nstream\n" + commands + "\nendstream",
  ];
  let body = "%PDF-1.4\n";
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((obj, i) => {
    xref += String(body.length).padStart(10, "0") + " 00000 n \n";
    body += (i+1) + " 0 obj\n" + obj + "\nendobj\n";
  });
  body += xref + "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + body.length + "\n%%EOF";
  assert.equal((await extractPdf(strToU8(body), pdf)).trim(), "Qshift Guide");
});
