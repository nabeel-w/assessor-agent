/**
 * @aa/ingest: walks folders, hashes, encrypts copies, calls sandbox, chunks text, writes store
 * (P2-T6). `ingestEvidence` is the whole of `aa ingest` below the command line.
 */
export {
  CHUNK_TOKENS,
  type ChunkDraft,
  chunkSegments,
  countTokens,
  OVERLAP_TOKENS,
} from "#src/chunk.ts";
export type { FolderIdentity, WalkHooks } from "#src/folders.ts";
export {
  type CheckedOptions,
  checkIngestOptions,
  type IngestInput,
  type IngestOptions,
  type IngestProgress,
  ingestEvidence,
} from "#src/ingest.ts";
export {
  type EvidenceParser,
  evidenceParser,
  INGEST_OUTPUT_BYTES,
  type MediaTypeClaim,
  sandboxParser,
} from "#src/parser.ts";
export {
  checkEvidencePath,
  type FolderProblem,
  type FoundFile,
  type WalkResult,
  type WalkTesting,
  walkEvidence,
} from "#src/walk.ts";
