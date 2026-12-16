import { err, MAX_SEARCH_HITS, ok, type Result, type SearchReport } from "@aa/core";
import { type KeywordQuery, openKeywordIndex, parseQuery, searchHit } from "@aa/search";
import { EVIDENCE_FILES_TABLE } from "@aa/store";
import { type Command, InvalidArgumentError } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { closeEngagement, type OpenEngagement, openEngagement } from "#src/engagement/session.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { renderSearchText } from "#src/search/render.ts";

/** Parses `--limit <n>`: 1 to `MAX_SEARCH_HITS`. */
function parseLimit(value: string): number {
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SEARCH_HITS) {
    throw new InvalidArgumentError(`expected a whole number from 1 to ${MAX_SEARCH_HITS}`);
  }
  return limit;
}

interface SearchRequest {
  readonly query: KeywordQuery;
  readonly limit: number;
  readonly any: boolean;
}

/**
 * Indexes what was ingested since the last search, searches, and records `search.ran` (counts
 * only). The file paths shown come from the evidence file rows: only their paths are decrypted.
 */
async function runSearch(
  opened: OpenEngagement,
  request: SearchRequest,
): Promise<Result<SearchReport>> {
  const { store, session, log } = opened;
  const index = await openKeywordIndex(store, session);
  if (!index.ok) return index;
  const indexed = await index.value.sync();
  if (!indexed.ok) return indexed;
  const match = request.any ? "any" : "all";
  const hits = await index.value.search(request.query, { limit: request.limit, match });
  if (!hits.ok) return hits;
  const files = await store.listFields(EVIDENCE_FILES_TABLE, ["id", "originalPath"]);
  if (!files.ok) return files;
  const paths = new Map(files.value.map((file) => [file.id, file.originalPath]));
  const report: SearchReport = {
    engagementId: store.engagementId,
    mode: "keyword",
    backend: index.value.backend,
    match,
    indexed: indexed.value,
    hits: hits.value.map((hit) => searchHit(hit, paths.get(hit.chunk.fileId) ?? "?")),
  };
  const { engagementId: _id, hits: found, ...counts } = report;
  const audited = await log.append("assessor", {
    action: "search.ran",
    payload: { ...counts, hits: found.length },
  });
  return audited.ok ? ok(report) : audited;
}

/**
 * `aa search <query...> --engagement <id> [--limit <n>] [--any] [--recovery] [--data-dir]
 * [--json]` (P3-T1; FR-13, FR-26): keyword search over the engagement's evidence, with where each
 * hit is (file, inner file, page, lines, cells) and the matched spans. Quoted words are a phrase;
 * `ISM-1234`, dotted acronyms and version numbers are single words. Every word must be in a hit
 * unless `--any` is given. Chunks ingested since the last search are indexed first. With no
 * embedding endpoint (all of P3-T1) it runs the keyword leg alone, and says so.
 */
export function registerSearch(program: Command, deps: CommandDeps): void {
  program
    .command("search")
    .description("search the engagement's evidence by keyword, with citations")
    .argument("<query...>", 'words to find; "quoted words" must appear together')
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--limit <n>", `how many hits to show, 1 to ${MAX_SEARCH_HITS}`, parseLimit, 10)
    .option("--any", "find chunks with any of the words, not all of them")
    .option("--recovery", "unlock with the recovery code instead of the keychain or passphrase")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (words, options) => {
      // The query is checked before the unlock, so a mistake costs no Argon2id unlock.
      const query = parseQuery(words.join(" "));
      if (!query.ok) {
        reportError(query.error, options);
        return;
      }
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const method = options.recovery === true ? "recovery" : "any";
      const opened = await openEngagement(dataRoot, options.engagement, method, deps);
      if (!opened.ok) {
        reportError(opened.error, options);
        return;
      }
      const request = { query: query.value, limit: options.limit, any: options.any === true };
      const searched = await runSearch(opened.value, request);
      const closed = await closeEngagement(opened.value, "exit");
      const result: Result<SearchReport> = searched.ok && !closed.ok ? err(closed.error) : searched;
      writeResult(result, options, renderSearchText);
    });
}
