import type { ParsedSegment } from "@aa/core";
import { wholeTextSegments } from "#src/lines.ts";

/** The parts of an email that become its text; every header is optional. */
export interface MessageText {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly cc?: string | undefined;
  readonly date?: string | undefined;
  readonly subject?: string | undefined;
  readonly body: string;
}

const HEADERS = [
  ["From", "from"],
  ["To", "to"],
  ["Cc", "cc"],
  ["Date", "date"],
  ["Subject", "subject"],
] as const;

/** One mailbox as `Name <address>`, or whichever of the two is there. */
export function formatMailbox(name: string | undefined, address: string | undefined): string {
  if (name && address) return `${name} <${address}>`;
  return name || address || "";
}

/**
 * An email as one text segment: the headers people cite (one line each, folded values joined),
 * a blank line, then the body. Line positions count from the first header line.
 */
export function messageSegments(message: MessageText): ParsedSegment[] {
  const header = HEADERS.flatMap(([label, key]) => {
    const value = message[key]?.replace(/\s*[\r\n]+\s*/g, " ").trim();
    return value ? [`${label}: ${value}`] : [];
  });
  const text = header.length === 0 ? message.body : `${header.join("\n")}\n\n${message.body}`;
  return wholeTextSegments(text);
}
