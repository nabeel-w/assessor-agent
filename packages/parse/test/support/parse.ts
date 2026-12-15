import { PARSE_LIMITS, type ParseLimits, type ParseOutput, type Result } from "@aa/core";
import { MEDIA } from "#src/media-types.ts";
import { LEAF_PARSERS, parseFileBytes } from "#src/registry.ts";

/** Parses synthetic bytes as the worker would, with the real limits or tighter ones. */
export const parseBytes = (
  bytes: Uint8Array,
  declared: string = MEDIA.unknown,
  limits: Partial<ParseLimits> = {},
): Promise<Result<ParseOutput>> =>
  parseFileBytes(bytes, declared, LEAF_PARSERS, { ...PARSE_LIMITS, ...limits });

/** The value of an ok result, or a test failure naming the error. */
export function expectOk(result: Result<ParseOutput>): ParseOutput {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

export const errorCode = (result: Result<unknown>) => (result.ok ? "ok" : result.error.code);
