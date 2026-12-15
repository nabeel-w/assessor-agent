import type { MediaType, ParseOutput } from "#src/parse.ts";
import type { Result } from "#src/result.ts";

/**
 * One file-format parser (BUILD-SPEC, Ports and adapters). Parsers run only inside the parse
 * sandbox child: they get one file's bytes and return text with positions. They never read or
 * write files, open sockets or spawn processes. A parser returns `SECURITY_LIMIT_EXCEEDED` when
 * the file breaks one of its hard limits, and `INTERNAL_PARSE_FAILED` for anything else it cannot
 * read; the sandbox replaces the message with its own fixed text either way.
 */
export interface ParserPort {
  readonly mediaType: MediaType;
  parse(bytes: Uint8Array): Promise<Result<ParseOutput>>;
}
