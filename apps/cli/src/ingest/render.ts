import { type IngestProblem, type IngestReport, MB, quotedName } from "@aa/core";

const row = (label: string, value: string): string => `  ${label.padEnd(12)}${value}\n`;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Bytes in decimal megabytes, as the spec writes its limits. */
const megabytes = (bytes: number) => `${(bytes / MB).toFixed(1)} MB`;

const PROBLEM: Record<IngestProblem["status"], string> = {
  failed: "no text",
  needs_ocr: "needs OCR",
  not_stored: "not stored",
};

/** One problem line: what went wrong, then the file, quoted so its name cannot break the line. */
const problemLine = (problem: IngestProblem) => {
  const what =
    problem.reason === undefined
      ? PROBLEM[problem.status]
      : `${PROBLEM[problem.status]} (${problem.reason})`;
  return `  ${what.padEnd(34)}${quotedName(problem.path)}\n`;
};

/**
 * `aa ingest`: what the run found, stored and left, then each file that gave no text or was not
 * stored. File names are shown only there, each quoted and escaped (#89); text never is.
 */
export function renderIngestText(report: IngestReport): string {
  const { hidden, symlink, special } = report.skipped;
  const skipped = hidden + symlink + special;
  const lines = [
    `Evidence ingested into engagement ${report.engagementId}, labelled ${report.label}.\n`,
    row(
      "found",
      `${count(report.found, "file")}${skipped === 0 ? "" : `; skipped ${hidden} hidden, ${symlink} links, ${special} other`}`,
    ),
    row(
      "stored",
      `${report.stored} (${megabytes(report.bytes)}, ${count(report.chunks, "chunk")})`,
    ),
    row("unchanged", `${report.unchanged} already stored`),
  ];
  if (report.discarded > 0) {
    lines.push(
      row("discarded", `${count(report.discarded, "copy", "copies")} left by an interrupted run`),
    );
  }
  if (report.problems.length > 0) {
    lines.push(
      `\n${count(report.problems.length, "file")} need a look:\n`,
      ...report.problems.map(problemLine),
    );
  }
  if (!report.complete) {
    lines.push("\nStopped before the last file. Run the same aa ingest again to carry on.\n");
  }
  return lines.join("");
}
