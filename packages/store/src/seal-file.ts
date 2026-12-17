import { rm } from "node:fs/promises";
import { aaError, fromPromise, type Result } from "@aa/core";
import { ioError } from "#src/io-error.ts";
import { readPlainFile, writePlainFile } from "#src/plain-file.ts";

/**
 * `audit/seal.json`, the latest signed chain head (BUILD-SPEC, Engagement folder layout). The
 * store reads and writes its text; `@aa/audit` owns its format and checks its signature. It holds
 * no client data, so it is kept in clear (plain-file.ts); its fields are on the spec's plaintext
 * list (Amendment A2).
 */

/** Far above any real seal (a few hundred bytes): a larger file is not one we wrote. */
const MAX_SEAL_BYTES = 16 * 1024;

const TOO_LARGE = aaError("SECURITY_TAMPER_DETECTED", "The audit seal file is not a seal");
const readFailed = ioError("Reading the audit seal failed");
const writeFailed = ioError("Writing the audit seal failed");

/** The seal's text, or null when there is no seal yet. */
export const readSealFile = (path: string): Promise<Result<string | null>> =>
  readPlainFile(path, MAX_SEAL_BYTES, TOO_LARGE, readFailed);

/**
 * Replaces the seal atomically (`writeAtomically`). The audit log has one writer, which runs its
 * appends one at a time, so a `.partial` left by a crash is that writer's own and is removed
 * first; otherwise it would block every later seal.
 */
export async function writeSealFile(path: string, text: string): Promise<Result<void>> {
  const stale = await fromPromise(rm(`${path}.partial`, { force: true }), writeFailed);
  if (!stale.ok) return stale;
  return writePlainFile(path, text, writeFailed);
}
