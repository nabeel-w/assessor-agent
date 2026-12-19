import {
  type Chunk,
  ChunkId,
  type CitationClaim,
  type InjectionFlag,
  MIN_QUOTE_CHARS,
  normaliseQuote,
  ok,
  type Result,
  type Span,
} from "@aa/core";
import type { GuardEvidence } from "#src/evidence.ts";
import { overlapsFlag, screenChunk } from "#src/injection.ts";
import { findQuotes } from "#src/quote.ts";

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

/** A cited chunk as read, with the injection flags of its text. */
interface ReadChunk {
  readonly chunk: Chunk;
  readonly flags: readonly InjectionFlag[];
}

/**
 * Checks one citation against its chunk (null: no such chunk). When the quote is in the text more
 * than once, an occurrence outside flagged text is preferred, so a clean copy is not refused for a
 * flagged one (#140).
 */
function checkOne(claim: CitationClaim, read: ReadChunk | null): CitationCheck {
  if (read === null) return { status: "missing" };
  if (normaliseQuote(claim.quote).length < MIN_QUOTE_CHARS) return { status: "too-short" };
  const { chunk, flags } = read;
  const found = findQuotes(chunk.text, claim.quote);
  const at = found.find((place) => !overlapsFlag(place, flags)) ?? found[0];
  if (at === undefined) return { status: "unmatched" };
  const span: Span = { chunkId: chunk.id, ...at, quote: chunk.text.slice(at.start, at.end) };
  return { status: "verified", span, chunk, flagged: overlapsFlag(at, flags) };
}

/** The chunk with its flags, screened with the chunk before it in the file; null for none. */
async function readChunk(evidence: GuardEvidence, id: ChunkId): Promise<Result<ReadChunk | null>> {
  const chunk = await evidence.chunk(id);
  if (!chunk.ok || chunk.value === null) return chunk.ok ? ok(null) : chunk;
  const before = await evidence.before(chunk.value);
  if (!before.ok) return before;
  return ok({ chunk: chunk.value, flags: screenChunk(chunk.value.text, before.value?.text) });
}

/**
 * Checks every citation, in order, reading each cited chunk once. A store failure is an error,
 * not a guard verdict: it says nothing about the proposal.
 */
export async function checkCitations(
  claims: readonly CitationClaim[],
  evidence: GuardEvidence,
): Promise<Result<CitationCheck[]>> {
  const chunks = new Map<string, ReadChunk | null>();
  for (const { chunkId } of claims) {
    if (chunks.has(chunkId)) continue;
    const id = ChunkId.safeParse(chunkId);
    if (!id.success) {
      chunks.set(chunkId, null);
      continue;
    }
    const read = await readChunk(evidence, id.data);
    if (!read.ok) return read;
    chunks.set(chunkId, read.value);
  }
  return ok(claims.map((claim) => checkOne(claim, chunks.get(claim.chunkId) ?? null)));
}

/** The citations that support a proposal: verified, and not resting on flagged text. */
export const supporting = (checks: readonly CitationCheck[]) =>
  checks.flatMap((check) => (check.status === "verified" && !check.flagged ? [check] : []));
