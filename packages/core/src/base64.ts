import { z } from "zod";

/** Decoded length of padded base64 text, without decoding it (the text is checked first). */
export const decodedLength = (text: string): number =>
  (text.length / 4) * 3 - (text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0);

/**
 * Exactly `bytes` bytes as base64, for plaintext files with no byte type (`engagement.toml`,
 * `audit/seal.json`). A wrong length is refused at parse time, like any other change to the file.
 */
export const Base64Bytes = (bytes: number) =>
  z.base64().refine((text) => decodedLength(text) === bytes, `must encode ${bytes} bytes`);
