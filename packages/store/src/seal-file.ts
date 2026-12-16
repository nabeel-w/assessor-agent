import { rm } from "node:fs/promises";
import { aaError, err, fromPromise, ok, type Result } from "@aa/core";
import { writeBytesAtomically } from "#src/atomic-file.ts";
import { ioError } from "#src/io-error.ts";

/**
 * `audit/seal.json`, the latest signed chain head (BUILD-SPEC, Engagement folder layout). The
 * store reads and writes its text; `@aa/audit` owns its format and checks its signature. It holds
 * no client data, so it is the one file the store writes in clear besides `engagement.toml`; its
 * fields are on the spec's plaintext list (Amendment A2).
 */

/** Far above any real seal (a few hundred bytes): a larger file is not one we wrote. */
const MAX_SEAL_BYTES = 16 * 1024;

const TOO_LARGE = aaError("SECURITY_TAMPER_DETECTED", "The audit seal file is not a seal");
const readFailed = ioError("Reading the audit seal failed");
const writeFailed = ioError("Writing the audit seal failed");

/** The seal's text, or null when there is no seal yet. */
export async function readSealFile(path: string): Promise<Result<string | null>> {
  const file = Bun.file(path);
  const exists = await fromPromise(file.exists(), readFailed);
  if (!exists.ok || !exists.value) return exists.ok ? ok(null) : exists;
  if (file.size > MAX_SEAL_BYTES) return err(TOO_LARGE);
  return fromPromise(file.text(), readFailed);
}

/**
 * Replaces the seal atomically (`writeAtomically`). The audit log has one writer, which runs its
 * appends one at a time, so a `.partial` left by a crash is that writer's own and is removed
 * first; otherwise it would block every later seal.
 */
export async function writeSealFile(path: string, text: string): Promise<Result<void>> {
  const stale = await fromPromise(rm(`${path}.partial`, { force: true }), writeFailed);
  if (!stale.ok) return stale;
  return writeBytesAtomically(path, new TextEncoder().encode(text), writeFailed);
}
