import { basename, dirname, join } from "node:path";
import { parseSums, SUMS_FILE } from "@aa/core";
import { sha256 } from "@aa/crypto";
import type { DoctorCheck } from "#src/doctor/report.ts";

/**
 * Where the check looks and how it reads files. The offline bundle keeps each binary at
 * `<bundle>/<target>/aa` (or `aa.exe`) and `SHA256SUMS` at `<bundle>/`, so the binary's own
 * entry is `<target>/<file name>`.
 */
export interface BundleCheckInput {
  /** The running executable (`process.execPath`). */
  readonly execPath: string;
  /** A file's text, or undefined if there is no such file. */
  readonly readText: (path: string) => Promise<string | undefined>;
  /** A file's SHA-256 as lower-case hex. */
  readonly hashFile: (path: string) => Promise<string>;
}

const check = (status: DoctorCheck["status"], detail: string): DoctorCheck => ({
  name: "bundle",
  status,
  detail,
});

/**
 * Checks the running binary against the offline bundle it was installed from: its SHA-256 must
 * match its line in the bundle's `SHA256SUMS`. A binary that is not next to a bundle's
 * `SHA256SUMS`, or one the file does not list, was installed some other way and is skipped. The
 * signature over `SHA256SUMS` is checked with minisign by the person installing (INSTALL.md);
 * this check catches a binary that changed after it was unpacked.
 */
export async function checkBundle(input: BundleCheckInput): Promise<DoctorCheck> {
  const binDir = dirname(input.execPath);
  const entry = `${basename(binDir)}/${basename(input.execPath)}`;
  const text = await input.readText(join(dirname(binDir), SUMS_FILE));
  if (text === undefined) return check("skipped", "not run from an offline bundle");
  const parsed = parseSums(text);
  if (!parsed.ok) return check("failed", `the bundle's ${SUMS_FILE} cannot be read`);
  const expected = parsed.digests.find((digest) => digest.path === entry);
  if (expected === undefined)
    return check("skipped", `${SUMS_FILE} beside it does not list ${entry}`);
  let actual: string;
  try {
    actual = await input.hashFile(input.execPath);
  } catch {
    return check("failed", "cannot read this binary to check it");
  }
  return actual === expected.sha256
    ? check("ok", `${entry} matches the bundle's ${SUMS_FILE}`)
    : check("failed", `${entry} does not match the bundle's ${SUMS_FILE}; copy it again`);
}

/** Reads a file's text, or undefined if it is not there or cannot be read. */
async function readTextFile(path: string): Promise<string | undefined> {
  const file = Bun.file(path);
  try {
    return (await file.exists()) ? await file.text() : undefined;
  } catch {
    return undefined;
  }
}

/** SHA-256 of a file, streamed: the binary is over 100 MB. */
async function hashFile(path: string): Promise<string> {
  const hasher = sha256();
  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk);
  return hasher.digest().toHex();
}

/** The bundle check for the running process (or, in tests, for the binary at `execPath`). */
export const checkRunningBundle = (execPath: string = process.execPath): Promise<DoctorCheck> =>
  checkBundle({ execPath, readText: readTextFile, hashFile });
