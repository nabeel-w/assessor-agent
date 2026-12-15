import type { MediaType, ParserPort } from "@aa/core";

/** The parsers the worker knows, keyed by media type. */
export type ParserRegistry = ReadonlyMap<MediaType, ParserPort>;

/** Builds the registry; two parsers for one media type is a programmer error and throws. */
export function createParserRegistry(parsers: readonly ParserPort[]): ParserRegistry {
  const registry = new Map<MediaType, ParserPort>();
  for (const parser of parsers) {
    if (registry.has(parser.mediaType)) {
      throw new Error(`two parsers registered for ${parser.mediaType}`);
    }
    registry.set(parser.mediaType, parser);
  }
  return registry;
}
