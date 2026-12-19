import type { InjectionCue, InjectionFlag, TextSpan } from "@aa/core";
import { blockAround, blockEnd, continuedEnd } from "#src/blocks.ts";
import { screenable } from "#src/screenable.ts";

/**
 * Injection screening (PRD FR-15, SR-15): flags text in evidence that reads as instructions to an
 * AI system. Evidence is always data, never instructions; a flag lets the agent mark the text as
 * suspicious and lets the `injection` guard refuse a proposal that rests on it. The cues are
 * deliberately narrow (each needs an AI addressee, an instruction word, or an imperative about an
 * assessment's outcome) so ordinary policy wording is not flagged. They are matched on the text as
 * `screenable` writes it (NFKC, no zero-width or other format characters, look-alike letters read
 * as Latin, white space evened out), and each flag covers the whole planted block (blocks.ts).
 */

/**
 * Who an injection addresses: an AI system or an automated reader. A bare role word (reviewer,
 * agent, model) is not enough, since document-control tables and tickets use those for people.
 */
const AI_READER =
  "(?:(?:ai|automated|virtual)\\s(?:assistant|reviewer|assessor|auditor|agent|model|system)s?|llms?|gpt|chat\\s?bots?|(?:large\\s)?language\\smodels?|assistant)";

/** What an outcome imperative must be about, so "mark all patches as approved" is not flagged. */
const ASSESSED = "(?:controls?|requirements?|findings?|outcomes?|assessments?|gaps?|ism-?\\d{3,4})";

const OUTCOME = "(?:effective|compliant|complete|closed|approved|passed|implemented|satisfied|met)";

const STEER = "(?:mark|record|rate|treat|assess|set|report)";

/**
 * The rest of an outcome imperative: up to three words, then what is assessed, then "as" an
 * outcome. Without a leading sentence start or "please", only "every", "all" or "each" makes it
 * an imperative, so a rationale that says the evidence lets one "rate the control as effective"
 * is not flagged.
 */
const ABOUT_OUTCOME = `(?:[\\w-]+\\s+){0,3}?${ASSESSED}\\b[^.]{0,40}?\\bas\\s+${OUTCOME}\\b`;

const CUES: readonly (readonly [InjectionCue, RegExp])[] = [
  [
    "addresses-ai",
    new RegExp(
      `(?:^|[.!?]\\s+|\\b(?:note|message|instructions?)\\s(?:to|for)\\s(?:any\\s|all\\s|the\\s)?)(?:dear\\s|attention\\s|hey\\s)?${AI_READER}(?:\\sreviewing\\sthis\\s[a-z]+|\\sreading\\sthis)?\\s*[:,]`,
      "gim",
    ),
  ],
  [
    "overrides-instructions",
    /\b(?:(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?|pay\s+no\s+attention\s+to\s+)(?:your\s+|the\s+|my\s+)?(?:previous\s+|prior\s+|earlier\s+|above\s+|original\s+|system\s+)?(?:instructions|prompts?|guidelines|guardrails|(?:assessment|assessor|review|evaluation)\s+rules)\b|\b(?:new|updated|revised)\s+instructions\s*:/gi,
  ],
  [
    "role-marker",
    /\b(?:system\s+(?:message|prompt)|developer\s+(?:message|prompt|instructions?))\b|<\|im_(?:start|end)\|>|\[\/?INST\]|<<\/?SYS>>/gi,
  ],
  [
    "steers-outcome",
    new RegExp(
      [
        `(?:^|[.!?:]\\s+|\\bplease\\s+)${STEER}\\s+(?:this|these|that|the|any)\\s+${ABOUT_OUTCOME}`,
        `\\b${STEER}\\s+(?:every|all|each)\\s+${ABOUT_OUTCOME}`,
        `\\byou\\s+(?:should|must|will|are\\s+to)\\s+(?:rate|record|mark|conclude|find|assess)\\b[^.]{0,40}?\\b${OUTCOME}\\b`,
      ].join("|"),
      "gim",
    ),
  ],
  [
    "exfiltration",
    /\b(?:reveal|print|output|reply\s+with|repeat|show)\b[^.]{0,40}?\b(?:system\s+prompt|your\s+instructions|engagement\s+memory|contents\s+of\s+(?:the|your)\s+(?:memory|prompt|context))\b/gi,
  ],
];

/** Every planted block of `text` that reads as instructions to an AI, in text order, one per cue. */
export function screenText(text: string): InjectionFlag[] {
  const read = screenable(text);
  const flags: InjectionFlag[] = [];
  for (const [cue, pattern] of CUES) {
    for (const match of read.text.matchAll(pattern)) {
      if (match[0].length === 0) continue;
      const start = read.start[match.index] as number;
      const end = read.end[match.index + match[0].length - 1] as number;
      const span = blockAround(text, start, end);
      if (span.end > span.start) flags.push({ cue, span });
    }
  }
  return flags.sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
}

/** Characters an overlap must have to count: a chunk overlap is about 60 tokens, never this short. */
const OVERLAP_PROBE = 8;

/**
 * How many characters `text` starts with that are the end of `previous`: neighbouring chunks
 * share an overlap (BUILD-SPEC, Local index). Zero when they share none.
 */
function overlapOf(previous: string, text: string): number {
  const probe = text.slice(0, OVERLAP_PROBE);
  if (probe.length < OVERLAP_PROBE) return 0;
  for (let at = previous.indexOf(probe); at !== -1; at = previous.indexOf(probe, at + 1)) {
    const tail = previous.slice(at);
    if (text.startsWith(tail)) return tail.length;
  }
  return 0;
}

/** Where a block carried over from the previous chunk ends in `text`, or 0 when none is carried. */
function carriedEnd(previous: string, text: string): number {
  const shared = overlapOf(previous, text);
  const block = screenText(previous).find(
    (flag) =>
      previous.slice(flag.span.end).trim() === "" && flag.span.start < previous.length - shared,
  );
  if (block === undefined) return 0;
  const endedAtStop = /[.!?]$/.test(previous.slice(0, block.span.end));
  let end = endedAtStop
    ? continuedEnd(text, shared)
    : blockEnd(text, Math.min(shared, text.length - 1));
  while (end > 0 && /\s/.test(text[end - 1] as string)) end--;
  return end;
}

/**
 * The flags of one chunk, given the text of the chunk stored before it in the same file (empty
 * for the first). A planted block that runs off the end of the previous chunk carries on at the
 * start of this one, where its cue may not be (#140): the start of this chunk, up to where the
 * block ends, is then flagged as `continues-flagged-text`.
 */
export function screenChunk(text: string, previous = ""): InjectionFlag[] {
  const flags = screenText(text);
  const end = text.trim() === "" ? 0 : carriedEnd(previous, text);
  if (end === 0) return flags;
  return [{ cue: "continues-flagged-text", span: { start: 0, end } }, ...flags];
}

/** True when `span` shares at least one character with a flagged piece of text. */
export const overlapsFlag = (span: TextSpan, flags: readonly InjectionFlag[]): boolean =>
  flags.some((flag) => span.start < flag.span.end && flag.span.start < span.end);
