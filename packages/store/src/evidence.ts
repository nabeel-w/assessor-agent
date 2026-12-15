import { aaError, err, type Result, Sha256Hex } from "@aa/core";
import { constantTimeEqual, type FileKey, sha256 } from "@aa/crypto";
import { type PlaintextSink, readEncryptedFile } from "#src/encrypted-file.ts";

const BAD_DIGEST = aaError("USER_INVALID_ARGUMENT", "The expected SHA-256 is malformed");
const OTHER_CONTENT = aaError(
  "SECURITY_TAMPER_DETECTED",
  "An evidence copy does not match its file's SHA-256",
);

/**
 * Reads an evidence copy into `sink` and hashes it on the way; ok only when every chunk verified
 * and the content's SHA-256 is `expectedHex` (the file's sealed `sha256`). The sink has seen the
 * content by then, so the PlaintextSink rule holds: use nothing it got unless the read is ok.
 */
export async function readVerifiedEvidence(
  path: string,
  key: FileKey,
  expectedHex: string,
  sink: PlaintextSink,
): Promise<Result<void>> {
  if (!Sha256Hex.safeParse(expectedHex).success) return err(BAD_DIGEST);
  const hasher = sha256();
  const read = await readEncryptedFile(path, key, async (chunk) => {
    hasher.update(chunk);
    await sink(chunk);
  });
  if (!read.ok) return read;
  const matches = constantTimeEqual(hasher.digest(), Uint8Array.fromHex(expectedHex));
  return matches ? read : err(OTHER_CONTENT);
}
