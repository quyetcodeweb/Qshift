const maxText = 60000;
class ImportLimit extends Error {}

async function readWord(bytes) {
  const { unzipSync, strFromU8 } = await import("fflate");
  const filename = "word/document.xml";
  const archive = unzipSync(bytes, {
    filter: entry => entry.name === filename && entry.originalSize <= 8 * 1024 * 1024,
  });
  if (!archive[filename]) throw new Error("Tệp Word không hợp lệ hoặc quá lớn.");
  const { SaxesParser } = await import("saxes");
  const parser = new SaxesParser({ xmlns: true });
  let reading = false;
  let text = "";
  parser.on("opentag", tag => {
    reading = tag.local === "t";
    if (tag.local === "tab") text += "\t";
    if (tag.local === "br") text += "\n";
  });
  parser.on("text", value => { if (reading) text += value; });
  parser.on("closetag", tag => {
    reading = false;
    if (tag.local === "p") text += "\n";
  });
  parser.write(strFromU8(archive[filename])).close();
  return text;
}

async function readPdf(bytes) {
  const [pdf, worker] = await Promise.all([
    import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  return extractPdf(bytes, pdf);
}

export async function extractPdf(bytes, pdf) {
  const task = pdf.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true });
  try {
    const document = await task.promise;
    if (document.numPages > 150) throw new ImportLimit("Vui lòng tách PDF thành các phần tối đa 150 trang.");
    let text = "";
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const { items } = await page.getTextContent();
      text += items.map(item => item.str ? item.str + (item.hasEOL ? "\n" : " ") : "").join("") + "\n";
      page.cleanup();
      if (text.length > maxText) throw new ImportLimit("Tài liệu vượt 60.000 ký tự. Hãy tách thành nhiều phần.");
    }
    return text;
  } finally {
    await task.destroy();
  }
}

export async function importText(file) {
  if (file.size > 8 * 1024 * 1024) throw new Error("Chọn tệp tối đa 8 MB.");
  const type = file.name.split(".").at(-1).toLowerCase();
  if (!["txt", "md", "pdf", "docx"].includes(type)) throw new Error("Chọn PDF, Word (.docx), .txt hoặc .md.");
  let text;
  try {
    if (type === "txt" || type === "md") text = await file.text();
    else {
      const bytes = new Uint8Array(await file.arrayBuffer());
      text = type === "docx" ? await readWord(bytes) : await readPdf(bytes);
    }
  } catch (error) {
    if (error instanceof ImportLimit) throw error;
    throw new Error("Không đọc được tệp. Kiểm tra định dạng và bỏ mật khẩu hoặc dán văn bản trực tiếp.");
  }
  text = text.replaceAll("\0", "").trim();
  if (!text) throw new Error("Không tìm thấy chữ. Với tài liệu quét, hãy nhận dạng chữ trước hoặc dán nội dung.");
  if (text.length > maxText) throw new ImportLimit("Tài liệu vượt 60.000 ký tự. Hãy tách thành nhiều phần.");
  return { title: file.name.replace(/\.[^.]+$/, "").slice(0, 140), body: text };
}
