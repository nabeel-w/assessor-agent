import { bm25Idf, bm25Term, type MemoryItem, type SearchMatch, type TextSpan } from "@aa/core";
import { type KeywordQuery, matchText, queryTokens, tokenise } from "@aa/search";

/** An item a search ranked, with the query's spans in its text. */
export interface RankedItem {
  readonly item: MemoryItem;
  readonly score: number;
  readonly spans: readonly TextSpan[];
}

/** How often each token is in one item's text, and how many tokens it has. */
interface Counted {
  readonly item: MemoryItem;
  readonly length: number;
  readonly counts: ReadonlyMap<string, number>;
}

function counted(item: MemoryItem): Counted {
  const counts = new Map<string, number>();
  const tokens = tokenise(item.text);
  for (const { text } of tokens) counts.set(text, (counts.get(text) ?? 0) + 1);
  return { item, length: tokens.length, counts };
}

/**
 * The keyword leg over memory: the items that match `query` (`all` or `any` of its terms and
 * phrases, phrases in order), ranked by the same bm25 as the evidence index, over the items'
 * decrypted text in memory. Memory is small (at most `MAX_MEMORY_ITEMS` items), so it keeps no
 * index of its own on disk, not even of blinded tokens. Equal scores keep id order.
 */
export function rankByKeyword(
  items: readonly MemoryItem[],
  query: KeywordQuery,
  match: SearchMatch,
): RankedItem[] {
  const all = items.map(counted);
  const tokens = queryTokens(query);
  const total = all.reduce((sum, { length }) => sum + length, 0);
  const average = all.length === 0 ? 1 : Math.max(total / all.length, 1);
  const idf = new Map(
    tokens.map((token) => {
      const df = all.filter(({ counts }) => counts.has(token)).length;
      return [token, bm25Idf(all.length, df)];
    }),
  );
  const ranked: RankedItem[] = [];
  for (const { item, length, counts } of all) {
    const found = matchText(item.text, query, match);
    if (!found.hit) continue;
    let score = 0;
    for (const token of tokens) {
      const tf = counts.get(token) ?? 0;
      if (tf > 0) score += bm25Term(idf.get(token) ?? 0, tf, length, average);
    }
    ranked.push({ item, score, spans: found.spans });
  }
  return ranked.sort((a, b) => b.score - a.score || (a.item.id < b.item.id ? -1 : 1));
}
