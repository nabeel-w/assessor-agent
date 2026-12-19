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

/** The media type of an XLSX workbook, `workbook`'s default. */
export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** What a `workbook` may set besides its chunks. */
export interface WorkbookOptions {
  /** Overrides any field of the file record; the media type is XLSX unless given (CSV: `text/csv`). */
  readonly file?: Partial<EvidenceFile>;
  /** The cell range every chunk carries, as ingest records the rows a chunk holds. */
  readonly cellRange?: string;
}

/**
 * A spreadsheet whose chunks are given as their sheet (page) and their rows of cells, as ingest
 * stores them: one line per row, its cells separated by tabs. Two chunks may share a sheet.
 */
export function workbook(
  path: string,
  chunks: readonly (readonly [number, readonly (readonly string[])[]])[],
  options: WorkbookOptions = {},
): RuleDocument {
  const base = document(path, [], { mediaType: XLSX, ...options.file });
  return {
    file: base.file,
    chunks: chunks.map(([page, rows]) => ({
      id: ChunkId.generate(),
      fileId: base.file.id,
      text: rows.map((cells) => cells.join("\t")).join("\n"),
      page,
      tokens: 1,
      ...(options.cellRange === undefined ? {} : { cellRange: options.cellRange }),
    })),
  };
}
