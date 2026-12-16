/**
 * A minimal PDF writer for test fixtures: each page shows its lines in Helvetica, one of the
 * standard fonts, so nothing is embedded and PDF.js needs no font file. Test code only.
 */

const LINE_HEIGHT = 16;
const TOP = 760;

/** A PDF string literal with `\`, `(` and `)` escaped. */
const pdfString = (text: string) => `(${text.replace(/[\\()]/g, (c) => `\\${c}`)})`;

function contentStream(lines: readonly string[]): string {
  const shown = lines.map(
    (line, i) => `${i === 0 ? "" : `0 -${LINE_HEIGHT} Td `}${pdfString(line)} Tj`,
  );
  return `BT /F1 12 Tf 72 ${TOP} Td ${shown.join(" ")} ET`;
}

/** A PDF with one page per entry of `pages`, each a list of lines. */
export function simplePdf(pages: readonly (readonly string[])[]): Uint8Array {
  const fontId = 3;
  const pageIds = pages.map((_, i) => 4 + i * 2);
  const objects = new Map<number, string>([
    [1, "<< /Type /Catalog /Pages 2 0 R >>"],
    [
      2,
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    ],
    [fontId, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"],
  ]);
  pages.forEach((lines, i) => {
    const pageId = pageIds[i] as number;
    const stream = contentStream(lines);
    objects.set(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${pageId + 1} 0 R >>`,
    );
    objects.set(pageId + 1, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [id, object] of [...objects].sort(([a], [b]) => a - b)) {
    offsets[id] = body.length;
    body += `${id} 0 obj\n${object}\nendobj\n`;
  }
  const xrefAt = body.length;
  const size = objects.size + 1;
  const rows = offsets.slice(1).map((at) => `${String(at).padStart(10, "0")} 00000 n \n`);
  body += `xref\n0 ${size}\n0000000000 65535 f \n${rows.join("")}`;
  body += `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}
