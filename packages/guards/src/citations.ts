import {
  type Chunk,
  ChunkId,
  type CitationClaim,
  MIN_QUOTE_CHARS,
  normaliseQuote,
  ok,
  type Result,
  type Span,
} from "@aa/core";
import type { GuardEvidence } from "#src/evidence.ts";
import { overlapsFlag, screenText } from "#src/injection.ts";
import { findQuote } from "#src/quote.ts";

/**
 * What the guards found for one citation: its chunk is not there (`missing`), its quote is too
 * short to prove anything or not in the chunk's text, or it is `verified` with the exact span it
 * quotes, the chunk it is in, and whether that span overlaps text the injection screen flags.
 */
export type CitationCheck =
  | { readonly status: "missing" }
  | { readonly status: "too-short" }
  | { readonly status: "unmatched" }
  | {
      readonly status: "verified";
      readonly span: Span;
      readonly chunk: Chunk;
      readonly flagged: boolean;
    };

/** Checks one citation against its chunk (null: no such chunk). */
function checkOne(claim: CitationClaim, chunk: Chunk | null): CitationCheck {
  if (chunk === null) return { status: "missing" };
  if (normaliseQuote(claim.quote).length < MIN_QUOTE_CHARS) return { status: "too-short" };
  const at = findQuote(chunk.text, claim.quote);
  if (at === null) return { status: "unmatched" };
  const span: Span = { chunkId: chunk.id, ...at, quote: chunk.text.slice(at.start, at.end) };
  return { status: "verified", span, chunk, flagged: overlapsFlag(at, screenText(chunk.text)) };
}

/**
 * Checks every citation, in order, reading each cited chunk once. A store failure is an error,
 * not a guard verdict: it says nothing about the proposal.
 */
export async function checkCitations(
  claims: readonly CitationClaim[],
  evidence: GuardEvidence,
): Promise<Result<CitationCheck[]>> {
  const chunks = new Map<string, Chunk | null>();
  for (const { chunkId } of claims) {
    if (chunks.has(chunkId)) continue;
    const id = ChunkId.safeParse(chunkId);
    if (!id.success) {
      chunks.set(chunkId, null);
      continue;
    }
    const read = await evidence.chunk(id.data);
    if (!read.ok) return read;
    chunks.set(chunkId, read.value);
  }
  return ok(claims.map((claim) => checkOne(claim, chunks.get(claim.chunkId) ?? null)));
}

/** The citations that support a proposal: verified, and not resting on flagged text. */
export const supporting = (checks: readonly CitationCheck[]) =>
  checks.flatMap((check) => (check.status === "verified" && !check.flagged ? [check] : []));
