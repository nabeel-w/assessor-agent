import { DocumentId, only, SectionNumber } from "@aa/core";
import type { PagedLine } from "#src/own-text.ts";

/**
 * FR-44's reading of text: the "see document X, section Y" references a sentence makes, the
 * numbered sections of a document, and whether a section's text shares a claim's subject. All of
 * it is plain pattern matching, the same on every machine.
 */

/** One reference: the document id and section a sentence names, and the sentence. */
export interface Reference {
  readonly sentence: string;
  readonly documentId: DocumentId;
  readonly section: SectionNumber;
}

const ID = "\\(?\\b(?<id>[A-Z]{2,5}-\\d{3})\\b\\)?";
const SECTION = "(?:[Ss]ection|[Ss]ect\\.|s\\.|§)\\s*(?<section>\\d{1,3}(?:\\.\\d{1,3})*)";
/** The words a reference names its document by: up to eight capitalised words before its id. */
const NAME = "(?:\\b(?:the|our)\\s+)?(?:[A-Z][\\w-]*\\s+){0,8}";

/** `the Patch Management Policy (POL-004), section 3.2`, `see POL-004 s. 3.2`. */
const ID_THEN_SECTION = new RegExp(`${NAME}${ID},?\\s*${SECTION}`, "g");
/** `section 3.2 of the Patch Management Policy (POL-004)`. */
const SECTION_THEN_ID = new RegExp(`${SECTION}\\s+of\\s+${NAME}${ID}`, "g");

/** A line's sentences: cells of a spreadsheet row apart, then at each full stop before a capital. */
export const sentencesOf = (line: string): string[] =>
  line
    .split("\t")
    .flatMap((cell) => cell.split(/(?<=[.!?])\s+(?=[A-Z(])/))
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "");

/** Every reference `sentence` makes, in order, and the sentence with the references taken out. */
export function referencesIn(sentence: string): { references: Reference[]; claim: string } {
  const found: { index: number; reference: Reference }[] = [];
  let claim = sentence;
  for (const pattern of [ID_THEN_SECTION, SECTION_THEN_ID]) {
    for (const match of sentence.matchAll(pattern)) {
      const documentId = only(DocumentId, match.groups?.id);
      const section = only(SectionNumber, match.groups?.section);
      if (documentId === undefined || section === undefined) continue;
      found.push({ index: match.index, reference: { sentence, documentId, section } });
      claim = claim.replace(match[0], " ");
    }
  }
  found.sort((a, b) => a.index - b.index);
  return { references: found.map((item) => item.reference), claim };
}

/** One numbered section of a document: its number, heading and the lines under it. */
export interface Section {
  readonly number: SectionNumber;
  readonly title: string;
  readonly lines: readonly string[];
}

/**
 * A numbered heading: `## 3.2 Internet-facing services`, `2 Internet and email use`,
 * `Section 4. Exceptions`. A heading is short and does not end like a sentence, so a numbered
 * step (`1. Raise a ticket.`) or a line that starts with a quantity (`90 days of logs are kept.`)
 * is not one.
 */
const HEADING = /^(?:#{1,6}\s*)?(?:section\s+)?(\d{1,3}(?:\.\d{1,3})*)\.?\s+(\S.{0,120})$/i;
const MAX_HEADING_WORDS = 12;

function headingOf(line: string): { number: SectionNumber; title: string } | undefined {
  const match = HEADING.exec(line);
  const number = only(SectionNumber, match?.[1]);
  const title = match?.[2]?.trim();
  if (number === undefined || title === undefined || /[.:;,]$/.test(title)) return undefined;
  return title.split(/\s+/).length > MAX_HEADING_WORDS ? undefined : { number, title };
}

const within = (number: string, section: string) =>
  number === section || number.startsWith(`${section}.`);

/**
 * Section `number` of a document: from its heading (or, for a section whose subsections alone are
 * headed, the first of them) to the next heading outside it.
 */
export function sectionOf(lines: readonly PagedLine[], number: SectionNumber): Section | undefined {
  const headings = lines.map((line) => headingOf(line.text));
  const start = headings.findIndex(
    (heading) => heading !== undefined && within(heading.number, number),
  );
  const first = headings[start];
  if (first === undefined) return undefined;
  const end = headings.findIndex(
    (heading, index) => index > start && heading !== undefined && !within(heading.number, number),
  );
  const headed = first.number === number;
  const body = lines.slice(headed ? start + 1 : start, end === -1 ? undefined : end);
  return {
    number,
    title: headed ? first.title : number,
    lines: [...new Set(body.map((line) => line.text))],
  };
}

/** Words that say nothing of a claim's subject: function words and the words of referring. */
const STOP_WORDS = new Set(
  (
    "a an and are as at be by for from has have in is it its of on or that the their this to " +
    "under was were which with all any each also see refer refers referred described describes " +
    "defined defines documented set sets out covered covers follow follows followed handled " +
    "outlined specified detailed explained given per accordance according listed stated section " +
    "document policy plan procedure standard"
  ).split(" "),
);

/** A word with a plural, past or -ing ending taken off: `patching` and `patches` give `patch`. */
const stem = (word: string): string => {
  for (const [ending, keep] of [
    ["ing", 4],
    ["ies", 3],
    ["ed", 4],
    ["es", 4],
    ["s", 3],
  ] as const) {
    if (word.endsWith(ending) && word.length - ending.length >= keep) {
      return word.slice(0, -ending.length);
    }
  }
  return word;
};

/** The stems of the words in `text` that can carry a subject. */
export const subjectWords = (text: string): string[] =>
  (text.toLowerCase().match(/\p{L}[\p{L}'-]*/gu) ?? [])
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word))
    .map(stem);

/** Two stems that name the same thing: equal, or one starts with the other (`servic`, `service`). */
const sameWord = (a: string, b: string) =>
  a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

/** Whether `section` shares a subject word with `claim` (its heading counts). */
export const supports = (section: Section, claim: readonly string[]): boolean => {
  const words = subjectWords([section.title, ...section.lines].join(" "));
  return claim.some((word) => words.some((other) => sameWord(word, other)));
};
