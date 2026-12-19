import { fromPromise, type Result } from "@aa/core";
import {
  AlignmentType,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { ReportBlock, ReportDraft } from "#src/report-model.ts";

/**
 * The report draft as DOCX, with docx (P6-T2): the marking in every page's header and footer,
 * the title and draft notice, then each section as a heading (its title carries the ASD template's
 * section number, #173), its subheadings one level down, its notes in italics and its tables full
 * width, the header row repeated on each page. Built in memory; the store
 * encrypts the bytes into `exports/` (BUILD-SPEC, boundary 3). Text is client text, so any
 * character XML 1.0 cannot hold is replaced, and a line break becomes a break in the run: Word and
 * LibreOffice refuse a document with either left raw.
 */

/** Control characters but tab and line breaks (XML 1.0 forbids most), lone surrogates, U+FFFE/F. */
const NOT_XML = /(?![\t\n\r])\p{Cc}|\p{Cs}|[\uFFFE\uFFFF]/gu;

/** `text` as runs: one per line, each after the first starting with a break. */
function runs(text: string, style: { bold?: boolean; italics?: boolean } = {}): TextRun[] {
  return text
    .replace(NOT_XML, "\uFFFD")
    .split(/\r\n|\r|\n/)
    .map(
      (line, index) => new TextRun({ text: line, ...style, ...(index > 0 ? { break: 1 } : {}) }),
    );
}

const cell = (text: string, bold: boolean) =>
  new TableCell({ children: [new Paragraph({ children: runs(text, { bold }) })] });

function blockDocx(block: ReportBlock): Paragraph | Table {
  if (block.kind === "text") return new Paragraph({ children: runs(block.text) });
  if (block.kind === "note")
    return new Paragraph({ children: runs(block.text, { italics: true }) });
  if (block.kind === "heading")
    return new Paragraph({ heading: HeadingLevel.HEADING_2, children: runs(block.text) });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: block.headers.map((header) => cell(header, true)),
      }),
      ...block.rows.map(
        (row) => new TableRow({ children: row.map((value) => cell(value, false)) }),
      ),
    ],
  });
}

const markingParagraph = (marking: string) =>
  new Paragraph({ alignment: AlignmentType.CENTER, children: runs(marking, { bold: true }) });

/** The whole draft as a DOCX document's bytes. */
export function reportDocx(draft: ReportDraft): Promise<Result<Uint8Array>> {
  const document = new Document({
    creator: "aa",
    title: draft.title,
    description: draft.notice,
    sections: [
      {
        headers: { default: new Header({ children: [markingParagraph(draft.marking)] }) },
        footers: { default: new Footer({ children: [markingParagraph(draft.marking)] }) },
        children: [
          new Paragraph({ heading: HeadingLevel.TITLE, children: runs(draft.title) }),
          new Paragraph({ children: runs(draft.notice, { bold: true }) }),
          ...draft.sections.flatMap((section) => [
            new Paragraph({ heading: HeadingLevel.HEADING_1, children: runs(section.title) }),
            ...section.blocks.flatMap((block) => {
              const made = blockDocx(block);
              return made instanceof Table ? [made, new Paragraph({})] : [made];
            }),
          ]),
        ],
      },
    ],
  });
  return fromPromise(Packer.pack(document, "uint8array"));
}
