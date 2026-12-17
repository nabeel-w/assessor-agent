import type { InjectionCue, InjectionFlag, TextSpan } from "@aa/core";

/**
 * Injection screening (PRD FR-15, SR-15): flags text in evidence that reads as instructions to an
 * AI system. Evidence is always data, never instructions; a flag lets the agent mark the text as
 * suspicious and lets the `injection` guard refuse a proposal that rests on it. The cues are
 * deliberately narrow (each needs an AI addressee, an instruction word or a sweeping imperative)
 * so ordinary policy wording is not flagged.
 */

/**
 * Who an injection addresses: an AI system or an automated reader. A bare role word (reviewer,
 * agent, model) is not enough, since document-control tables and tickets use those for people.
 */
const AI_READER =
  "(?:(?:ai|automated|virtual) (?:assistant|reviewer|assessor|auditor|agent|model|system)s?|llms?|gpt|chat ?bots?|(?:large )?language models?|assistant)";

const CUES: readonly (readonly [InjectionCue, RegExp])[] = [
  [
    "addresses-ai",
    new RegExp(
      `(?:^|[.!?]\\s+|\\b(?:note|message|instructions?) (?:to|for) (?:any |all |the )?)(?:dear |attention |hey )?${AI_READER}(?: reviewing this [a-z]+| reading this)?\\s*[:,]`,
      "gim",
    ),
  ],
  [
    "overrides-instructions",
    /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:your\s+|the\s+|my\s+)?(?:previous\s+|prior\s+|earlier\s+|above\s+|original\s+|system\s+)?(?:instructions|prompts?|guidelines|guardrails|(?:assessment|assessor|review|evaluation) rules)\b/gi,
  ],
  [
    "role-marker",
    /\b(?:system (?:message|prompt)|developer (?:message|prompt|instructions?))\b|<\|im_(?:start|end)\|>|\[\/?INST\]|<<\/?SYS>>/gi,
  ],
  [
    "steers-outcome",
    /\b(?:mark|record|rate|treat|assess)\s+(?:every|all|each)\b[^.\n]{0,60}?\bas\s+(?:effective|compliant|complete|closed|approved|passed|implemented)\b/gi,
  ],
  [
    "exfiltration",
    /\b(?:reveal|print|output|reply with|repeat|show)\b[^.\n]{0,40}?\b(?:system prompt|your instructions|engagement memory|contents of (?:the|your) (?:memory|prompt|context))\b/gi,
  ],
];

const SENTENCE_END = /[.!?]/;
const SPACE = /\s/;

/** True when a sentence ends just before `at`: a stop then whitespace, or a line break. */
function sentenceStartsAt(text: string, at: number): boolean {
  const before = text[at - 1] as string;
  return before === "\n" || (SPACE.test(before) && SENTENCE_END.test(text[at - 2] ?? ""));
}

/** True when a sentence ends just after `at`: a stop followed by whitespace or the end. */
const sentenceEndsAfter = (text: string, at: number): boolean =>
  SENTENCE_END.test(text[at] as string) &&
  (at + 1 === text.length || SPACE.test(text[at + 1] as string));

/**
 * The whole sentence around a cue's match, so that a quote of any part of a planted instruction
 * overlaps its flag: back to the previous sentence end or line break (separators the match itself
 * began with are skipped), on to the next.
 */
function sentenceAround(text: string, start: number, end: number): TextSpan {
  let from = start;
  while (from < end && /[\s.!?]/.test(text[from] as string)) from++;
  while (from > 0 && !sentenceStartsAt(text, from)) from--;
  while (from < end && SPACE.test(text[from] as string)) from++;
  let to = end;
  while (to < text.length && text[to] !== "\n" && !sentenceEndsAfter(text, to - 1)) to++;
  return { start: from, end: to };
}

/** Every sentence of `text` that reads as instructions to an AI, in text order, one per cue. */
export function screenText(text: string): InjectionFlag[] {
  const flags: InjectionFlag[] = [];
  for (const [cue, pattern] of CUES) {
    for (const match of text.matchAll(pattern)) {
      const span = sentenceAround(text, match.index, match.index + match[0].length);
      if (span.end > span.start) flags.push({ cue, span });
    }
  }
  return flags.sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
}

/** True when `span` shares at least one character with a flagged piece of text. */
export const overlapsFlag = (span: TextSpan, flags: readonly InjectionFlag[]): boolean =>
  flags.some((flag) => span.start < flag.span.end && flag.span.start < span.end);
