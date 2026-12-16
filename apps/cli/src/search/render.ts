import { quotedName, type SearchHit, type SearchReport } from "@aa/core";

const BACKEND = { fts5: "FTS5 index", postings: "postings index" } as const;

/** Where in its file a hit is: the inner file of an archive or email, page, lines, cells. */
function location(hit: SearchHit): string {
  const parts = [quotedName(hit.path)];
  if (hit.entryPath !== undefined) parts.push(`> ${hit.entryPath.map(quotedName).join(" > ")}`);
  if (hit.page !== undefined) parts.push(`page ${hit.page}`);
  if (hit.lineStart !== undefined) {
    const end = hit.lineEnd ?? hit.lineStart;
    parts.push(end === hit.lineStart ? `line ${hit.lineStart}` : `lines ${hit.lineStart}-${end}`);
  }
  if (hit.cellRange !== undefined) parts.push(`cells ${hit.cellRange}`);
  return parts.join(", ");
}

/**
 * `aa search`: which legs ran (keyword only, so far: said so, as the spec asks), then each hit
 * with its file (quoted and escaped), where in it, its score and a one-line excerpt (already made
 * safe for a terminal by `excerptOf`).
 */
export function renderSearchText(report: SearchReport): string {
  const legs =
    report.mode === "keyword" ? "keyword search only, no embedding endpoint used" : "hybrid search";
  const count = report.hits.length;
  const lines = [
    `${count === 0 ? "No" : count} ${count === 1 ? "hit" : "hits"} in engagement ${report.engagementId} (${legs}; ${BACKEND[report.backend]}, ${report.match === "all" ? "all words" : "any word"}).\n`,
  ];
  if (report.indexed > 0) lines.push(`Indexed ${report.indexed} new chunks first.\n`);
  report.hits.forEach((hit, index) => {
    lines.push(
      `\n${String(index + 1).padStart(3)}. ${location(hit)}  (score ${hit.score.toPrecision(3)})\n`,
    );
    lines.push(`     ${hit.excerpt}\n`);
  });
  return lines.join("");
}
