import { type MediaType, ok, PARSE_LIMITS, type ParserPort } from "@aa/core";
import { unzipSync } from "fflate";
import { ExpansionBudget } from "#src/tree/budget.ts";
import { verifyZipContainer } from "#src/zip/verify.ts";

/**
 * True if `bytes` is a canonical copy as `verifyZipContainer` writes it: checking it again gives
 * back the very same bytes.
 */
export function isCanonical(bytes: Uint8Array): boolean {
  const again = verifyZipContainer(bytes, new ExpansionBudget(PARSE_LIMITS, bytes.byteLength));
  return again.ok && Buffer.from(again.value.bytes).equals(bytes);
}

/**
 * A stand-in for a leaf parser built on JSZip (mammoth, hucre): it inflates every part, with no
 * stop at the declared size, so whatever reaches it must already have been checked. It throws,
 * failing the parse, if it is handed anything but the canonical copy. Each call records the
 * bytes its parts inflated to.
 */
export function canonicalLeaf(mediaType: MediaType) {
  const calls: number[] = [];
  const parser: ParserPort = {
    mediaType,
    async parse(bytes) {
      if (!isCanonical(bytes)) throw new Error("the leaf was given bytes that are not canonical");
      const parts = unzipSync(bytes);
      calls.push(Object.values(parts).reduce((n, part) => n + part.byteLength, 0));
      return ok({ mediaType, segments: [{ text: "document" }] });
    },
  };
  return { parser, calls };
}
