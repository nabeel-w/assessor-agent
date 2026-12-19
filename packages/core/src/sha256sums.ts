/**
 * The release's checksums file (`SHA256SUMS`), in the format `sha256sum --check` reads. The
 * release tool writes it; `aa doctor` reads it to check the binary it runs from in an offline
 * bundle. One parser for both, so they never disagree on what a line means.
 */

/** Name of the checksums file at the top of a release folder or offline bundle. */
export const SUMS_FILE = "SHA256SUMS";

/** One file's SHA-256 (lower-case hex), by its path relative to the release folder, with `/`. */
export interface FileDigest {
  readonly path: string;
  readonly sha256: string;
}

export type ParsedSums =
  | { readonly ok: true; readonly digests: readonly FileDigest[] }
  | { readonly ok: false; readonly message: string };

const HEX_SHA256 = /^[0-9a-f]{64}$/;

/** A relative, `/`-separated path with no `.` or `..` parts, on one line. */
export function isPlainRelativePath(path: string): boolean {
  if (path === "" || path.startsWith("/") || /[\\\r\n\0]/.test(path)) return false;
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/**
 * Parses a checksums file: `<hex>  <path>` lines (text mode) or `<hex> *<path>` (binary mode).
 * A line may end in CRLF, as it does in a copy that passed through Windows tools or git's
 * `autocrlf` (#113); the line break is not part of the path.
 */
export function parseSums(text: string): ParsedSums {
  const digests: FileDigest[] = [];
  const seen = new Set<string>();
  const lines = text.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  if (lines.at(-1) === "") lines.pop();
  for (const [index, line] of lines.entries()) {
    const match = /^([0-9a-f]+) [ *](.+)$/.exec(line);
    const sha256 = match?.[1] ?? "";
    const path = match?.[2] ?? "";
    if (!HEX_SHA256.test(sha256) || !isPlainRelativePath(path) || seen.has(path)) {
      return { ok: false, message: `line ${index + 1} is not a valid, unique checksum line` };
    }
    seen.add(path);
    digests.push({ path, sha256 });
  }
  return { ok: true, digests };
}
