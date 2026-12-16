import type {
  Classification,
  EngagementId,
  IngestProblem,
  IngestReport,
  IngestSkipReason,
} from "@aa/core";
import type { FileOutcome } from "#src/ingest-file.ts";
import type { FolderProblem } from "#src/walk.ts";

/** The report of one run, filled in file by file. */
export interface ReportBuilder {
  add(path: string, outcome: Exclude<FileOutcome, { kind: "stopped" }>): void;
  /** A folder the walk could not list, or that changed while it was listed. */
  folderNotListed(folder: FolderProblem): void;
  /** Marks the run as stopped before its last file. */
  stopEarly(): void;
  build(): IngestReport;
}

export interface ReportStart {
  readonly engagementId: EngagementId;
  readonly label: Classification;
  readonly found: number;
  readonly skipped: Readonly<Record<IngestSkipReason, number>>;
  readonly discarded: number;
}

export function reportBuilder(start: ReportStart): ReportBuilder {
  let complete = true;
  let stored = 0;
  let unchanged = 0;
  let chunks = 0;
  let bytes = 0;
  const problems: IngestProblem[] = [];
  return {
    add(path, outcome) {
      if (outcome.kind === "unchanged") {
        unchanged += 1;
        return;
      }
      if (outcome.kind === "not_stored") {
        problems.push({ path, status: "not_stored", reason: outcome.reason });
        return;
      }
      stored += 1;
      chunks += outcome.chunks;
      bytes += outcome.sizeBytes;
      if (outcome.status === "failed") {
        problems.push({
          path,
          status: "failed",
          ...(outcome.failure && { reason: outcome.failure }),
        });
      } else if (outcome.status === "needs_ocr") {
        problems.push({ path, status: "needs_ocr" });
      }
    },
    folderNotListed({ path, reason }) {
      problems.push({ path, status: "not_stored", reason, folder: true });
    },
    stopEarly() {
      complete = false;
    },
    build: () => ({
      engagementId: start.engagementId,
      label: start.label,
      complete,
      found: start.found,
      stored,
      unchanged,
      skipped: { ...start.skipped },
      chunks,
      bytes,
      discarded: start.discarded,
      problems: [...problems],
    }),
  };
}
