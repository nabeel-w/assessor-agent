import type { AaError } from "#src/errors.ts";
import type { Result } from "#src/result.ts";

/**
 * Runs a third-party reader that can leave a promise rejection behind with nobody to handle it
 * (PDF.js does on some damaged files), so such a rejection fails the one file it was reading
 * rather than the whole parse (BUILD-SPEC, Ports and adapters). Resolves to `work`'s result, or to
 * `err(error)` if `work` throws, rejects, or a rejection nobody handled is charged to it. Never
 * throws. The adapter that watches the process lives in `@aa/sandbox`, which owns the parse child.
 */
export type StrayRejectionGuard = <T>(
  work: () => Promise<Result<T>>,
  error: AaError,
) => Promise<Result<T>>;
