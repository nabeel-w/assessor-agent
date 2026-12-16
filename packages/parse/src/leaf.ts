import {
  err,
  type ParseLimits,
  type ParseOutput,
  type ParserPort,
  type Result,
  type StrayRejectionGuard,
} from "@aa/core";

/** What the tree walk hands every leaf parser besides the bytes. */
export interface LeafContext {
  /** Runs a third-party reader that can leave a promise rejection behind (`StrayRejectionGuard`). */
  readonly guard: StrayRejectionGuard;
  /** The walk's limits; a leaf called alone uses `PARSE_LIMITS`. */
  readonly limits: ParseLimits;
}

/**
 * A parser of one single file. Every `ParserPort` is one; a leaf that runs a reader under the
 * guard (PDF, images) takes the walk's context, and falls back to `PASS_THROUGH_GUARD` when
 * called alone.
 */
export interface LeafParser extends ParserPort {
  parse(bytes: Uint8Array, ctx?: LeafContext): Promise<Result<ParseOutput>>;
}

/**
 * The guard when none is given: it runs the work as it is and turns a throw into `err(error)`,
 * but watches for no stray rejection. Only for this package's tests and processes other than the
 * parse child; `aa __parse` passes the sandbox's guard (apps/cli, parse-worker).
 */
export const PASS_THROUGH_GUARD: StrayRejectionGuard = (work, error) =>
  Promise.resolve()
    .then(work)
    .catch(() => err(error));
