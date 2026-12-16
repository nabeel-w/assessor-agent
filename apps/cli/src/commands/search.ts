import { err, MAX_SEARCH_HITS, type Result, type SearchReport } from "@aa/core";
import { parseQuery } from "@aa/search";
import { type Command, InvalidArgumentError } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { closeEngagement, openEngagement } from "#src/engagement/session.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { renderSearchText } from "#src/search/render.ts";
import { runSearch } from "#src/search/run.ts";

/** Parses `--limit <n>`: 1 to `MAX_SEARCH_HITS`. */
function parseLimit(value: string): number {
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SEARCH_HITS) {
    throw new InvalidArgumentError(`expected a whole number from 1 to ${MAX_SEARCH_HITS}`);
  }
  return limit;
}

/**
 * `aa search <query...> --engagement <id> [--limit <n>] [--any] [--keyword-only] [--recovery]
 * [--data-dir] [--json]` (P3-T1, P3-T2; FR-13, FR-26): hybrid search over the engagement's
 * evidence, with where each hit is (file, inner file, page, lines, cells) and the matched spans.
 * The keyword leg: quoted words are a phrase; `ISM-1234`, dotted acronyms and version numbers are
 * single words; every word must be in a hit unless `--any` is given. The vector leg embeds the
 * query with the configured embeddings model, and the two are fused with RRF. Chunks ingested
 * since the last search are indexed and embedded first. With `--keyword-only`, no model
 * configured, the model unavailable or the vector index built with another model, it runs the
 * keyword leg alone, and says why.
 */
export function registerSearch(program: Command, deps: CommandDeps): void {
  program
    .command("search")
    .description("search the engagement's evidence by keyword and meaning, with citations")
    .argument("<query...>", 'words to find; "quoted words" must appear together')
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--limit <n>", `how many hits to show, 1 to ${MAX_SEARCH_HITS}`, parseLimit, 10)
    .option("--any", "find chunks with any of the words, not all of them")
    .option("--keyword-only", "search by keyword alone, without the embedding model")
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
      const request = {
        query: query.value,
        text: words.join(" "),
        limit: options.limit,
        any: options.any === true,
        keywordOnly: options.keywordOnly === true,
      };
      const searched = await runSearch(opened.value, request, deps);
      const closed = await closeEngagement(opened.value, "exit");
      const result: Result<SearchReport> = searched.ok && !closed.ok ? err(closed.error) : searched;
      writeResult(result, options, renderSearchText);
    });
}
