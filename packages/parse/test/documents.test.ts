import { describe, expect, test } from "bun:test";
import { docxParser } from "#src/docx.ts";
import { MAX_PDF_PAGES, PDFJS_OPTIONS, pdfParser } from "#src/pdf.ts";
import { xlsxParser } from "#src/xlsx.ts";
import { readFixture } from "./support/fixtures.ts";
import { simplePdf } from "./support/pdf-writer.ts";
import { storedZip } from "./support/zip.ts";

const codeOf = async (parse: Promise<{ ok: boolean; error?: { code: string } }>) =>
  (await parse).error?.code;

describe("PDF", () => {
  test("PDF.js gets no location to load anything from and eval stays off", () => {
    expect(PDFJS_OPTIONS).toMatchObject({ isEvalSupported: false, useWorkerFetch: false });
    expect(Object.keys(PDFJS_OPTIONS).filter((key) => /url/i.test(key))).toEqual([]);
  });

  test("refuses a document over the page limit before reading any page", async () => {
    const pages = Array.from({ length: MAX_PDF_PAGES + 1 }, () => ["x"]);
    expect(await codeOf(pdfParser.parse(simplePdf(pages)))).toBe("SECURITY_LIMIT_EXCEEDED");
  }, 30_000);

  test("the PDF.js build inside unpdf has no eval path", async () => {
    const build = await Bun.file(Bun.resolveSync("unpdf/pdfjs", import.meta.dir)).text();
    expect(build).not.toMatch(/new Function\s*\(|\beval\s*\(/);
  });

  test("a file that is not a PDF fails with a parse error", async () => {
    const notPdf = new TextEncoder().encode("%PDF-1.7\nnot really");
    expect(await codeOf(pdfParser.parse(notPdf))).toBe("INTERNAL_PARSE_FAILED");
  });
});

describe("DOCX and XLSX", () => {
  test("a zip that is not a document fails with a parse error", async () => {
    const zip = storedZip({ "readme.txt": "synthetic" });
    expect(await codeOf(docxParser.parse(zip))).toBe("INTERNAL_PARSE_FAILED");
    expect(await codeOf(xlsxParser.parse(zip))).toBe("INTERNAL_PARSE_FAILED");
  });

  test("bytes that are not a zip fail with a parse error", async () => {
    const bytes = new TextEncoder().encode("synthetic, not a zip");
    expect(await codeOf(docxParser.parse(bytes))).toBe("INTERNAL_PARSE_FAILED");
    expect(await codeOf(xlsxParser.parse(bytes))).toBe("INTERNAL_PARSE_FAILED");
  });

  test("parsing leaves the caller's bytes intact", async () => {
    for (const [file, parser] of [
      ["sample.pdf", pdfParser],
      ["sample.docx", docxParser],
      ["sample.xlsx", xlsxParser],
    ] as const) {
      const bytes = await readFixture(file);
      const copy = bytes.slice();
      await parser.parse(bytes);
      expect(bytes).toEqual(copy);
    }
  });
});
