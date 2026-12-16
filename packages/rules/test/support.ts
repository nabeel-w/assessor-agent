import { BlobId, ChunkId, type EvidenceFile, EvidenceFileId } from "@aa/core";
import type { RuleDocument, RuleInput } from "#src/input.ts";

/** Synthetic evidence only (guardrail 6). */

let next = 0;

/** A distinct SHA-256 for each call, unless a test gives one to make two files the same. */
const freshSha = () => (next++).toString(16).padStart(64, "0");

/**
 * An evidence file at `path` whose text is `chunks`, each a chunk's text, as ingest would store
 * it; `file` overrides any field of the file record.
 */
export function document(
  path: string,
  chunks: readonly string[],
  file: Partial<EvidenceFile> = {},
): RuleDocument {
  const id = EvidenceFileId.generate();
  return {
    file: {
      id,
      blobId: BlobId.generate(),
      sha256: freshSha(),
      originalPath: path,
      mediaType: "text/plain",
      sizeBytes: chunks.join("").length,
      ingestedAt: "2026-12-15T01:02:03.456Z",
      parseStatus: "parsed",
      label: "OS",
      ...file,
    },
    chunks: chunks.map((text) => ({ id: ChunkId.generate(), fileId: id, text, tokens: 1 })),
  };
}

export const inputOf = (...documents: RuleDocument[]): RuleInput => ({ documents });

/** The front page of a synthetic governance document, one line each. */
export const frontPage = (title: string, fields: Readonly<Record<string, string>>): string =>
  [
    "SYNTHETIC EVALUATION DATA - fictional organisation",
    "Synthetic Services",
    title,
    ...Object.entries(fields).map(([name, value]) => `${name}: ${value}`),
  ].join("\n");

/** A spreadsheet whose chunks are given as their sheet and their rows of cells. */
export function workbook(
  path: string,
  chunks: readonly (readonly [number, readonly string[][]])[],
): RuleDocument {
  const base = document(path, []);
  return {
    file: base.file,
    chunks: chunks.map(([page, rows]) => ({
      id: ChunkId.generate(),
      fileId: base.file.id,
      text: rows.map((cells) => cells.join("\t")).join("\n"),
      page,
      tokens: 1,
    })),
  };
}
