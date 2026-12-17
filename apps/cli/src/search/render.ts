import { type KeywordOnlyReason, quotedName, type SearchHit, type SearchReport } from "@aa/core";

const BACKEND = { fts5: "FTS5 index", postings: "postings index" } as const;

/** Why the keyword leg ran alone, as the spec asks the output to say. */
export const KEYWORD_ONLY: Readonly<Record<KeywordOnlyReason, string>> = {
  requested: "keyword search only, as --keyword-only asked",
  not_configured:
    "keyword search only, no embedding model configured (aa model set --role embeddings)",
  model_unavailable: "keyword search only, the embedding model could not be reached",
  index_mismatch:
    "keyword search only, the vector index was built with another embedding model (aa index rebuild)",
};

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
 * `aa search`: which legs ran (and, for keyword only, why: the spec asks the output to say so),
 * then each hit with its file (quoted and escaped), where in it, its score and a one-line excerpt
 * (already made safe for a terminal by `excerptOf`).
 */
export function renderSearchText(report: SearchReport): string {
  const legs =
    report.keywordOnly === undefined
      ? "hybrid search, keyword and vector"
      : KEYWORD_ONLY[report.keywordOnly];
  const count = report.hits.length;
  const lines = [
    `${count === 0 ? "No" : count} ${count === 1 ? "hit" : "hits"} in engagement ${report.engagementId} (${legs}; ${BACKEND[report.backend]}, ${report.match === "all" ? "all words" : "any word"}).\n`,
  ];
  if (report.indexed > 0) lines.push(`Indexed ${report.indexed} new chunks first.\n`);
  if (report.embedded > 0) lines.push(`Embedded ${report.embedded} new chunks first.\n`);
  report.hits.forEach((hit, index) => {
    lines.push(
      `\n${String(index + 1).padStart(3)}. ${location(hit)}  (score ${hit.score.toPrecision(3)})\n`,
    );
    lines.push(`     ${hit.excerpt}\n`);
  });
  return lines.join("");
}
