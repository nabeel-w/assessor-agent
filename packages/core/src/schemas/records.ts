import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { BlobId, ChunkId, EngagementId, EvidenceFileId } from "#src/ids.ts";
import { LINES_IN_ORDER, MediaType, SegmentFields } from "#src/parse.ts";
import { Classification, IsmVersion } from "#src/schemas/ism.ts";

/**
 * Records the engagement store keeps (BUILD-SPEC Appendix A). The store encrypts every field not
 * marked `plaintextAtRest` (at-rest.ts). Fields in clear are only ids, our own timestamps and
 * states we set, and the engagement metadata the spec lists as plaintext on disk.
 */

/** An instant as UTC ISO 8601 text, as `Temporal.Instant#toString()` writes it. */
export const IsoInstant = z.iso.datetime();
export type IsoInstant = z.infer<typeof IsoInstant>;

/** A SHA-256 digest as 64 lowercase hex characters. */
export const Sha256Hex = z.string().regex(/^[0-9a-f]{64}$/, "must be a lowercase SHA-256 digest");

/**
 * The engagement's own row. Its name is the client's, so it is encrypted. The model endpoint and
 * the wrapped keys are configuration and live in `engagement.toml`, not here.
 */
export const Engagement = z.strictObject({
  id: plaintextAtRest(EngagementId),
  name: z.string().min(1).max(200),
  classification: plaintextAtRest(Classification),
  ismVersion: plaintextAtRest(IsmVersion),
  createdAt: plaintextAtRest(IsoInstant),
});
export type Engagement = z.infer<typeof Engagement>;

/** Where an evidence file is in ingest (`needs_ocr`: an image with no OCR pack installed). */
export const ParseStatus = z.enum(["pending", "parsed", "failed", "needs_ocr"]);
export type ParseStatus = z.infer<typeof ParseStatus>;

/**
 * One ingested evidence file. Its encrypted copy is `evidence/<blobId>.enc`; the blob id is random,
 * never the hash. Hash, path, media type and size come from the client's file, so all are encrypted.
 */
export const EvidenceFile = z.strictObject({
  id: plaintextAtRest(EvidenceFileId),
  blobId: plaintextAtRest(BlobId),
  sha256: Sha256Hex,
  originalPath: z.string().min(1),
  mediaType: MediaType,
  sizeBytes: z.int().nonnegative(),
  ingestedAt: plaintextAtRest(IsoInstant),
  parseStatus: plaintextAtRest(ParseStatus),
});
export type EvidenceFile = z.infer<typeof EvidenceFile>;

/** One searchable piece of an evidence file: a parsed segment plus its ids and token count. */
export const Chunk = z
  .strictObject({
    id: plaintextAtRest(ChunkId),
    fileId: plaintextAtRest(EvidenceFileId),
    ...SegmentFields,
    tokens: z.int().nonnegative(),
  })
  .refine(...LINES_IN_ORDER);
export type Chunk = z.infer<typeof Chunk>;
