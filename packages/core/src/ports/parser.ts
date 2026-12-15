import type { Result } from "#src/result.ts";

export interface ParsedBlock {
  readonly text: string;
  readonly page?: number;
}

/** Turns one file's bytes into positioned text; runs only in the sandbox child. Refined in P2-T2. */
export interface ParserPort {
  parse(bytes: Uint8Array, mediaType: string): Promise<Result<readonly ParsedBlock[]>>;
}
