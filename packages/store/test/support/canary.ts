import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

/** How a canary could appear on disk if it leaked: each form as bytes to look for. */
export function canaryForms(canary: string): Map<string, Buffer> {
  const utf8 = Buffer.from(canary, "utf8");
  const forms = new Map<string, Buffer>([
    ["utf-8", utf8],
    ["utf-16le", Buffer.from(canary, "utf16le")],
    ["utf-16be", Buffer.from(canary, "utf16le").swap16()],
    ["hex", Buffer.from(utf8.toString("hex"))],
    ["json", Buffer.from(JSON.stringify(canary))],
  ]);
  // Base64 depends on where the text starts within a 3-byte group, so look for all three
  // alignments, keeping only the characters made from canary bits alone.
  for (const shift of [0, 1, 2]) {
    const encoded = Buffer.concat([Buffer.alloc(shift), utf8]).toString("base64");
    const start = Math.ceil((shift * 4) / 3);
    const end = Math.floor(((shift + utf8.length) * 4) / 3);
    forms.set(`base64+${shift}`, Buffer.from(encoded.slice(start, end)));
  }
  return forms;
}

async function filesUnder(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

/** One canary form found in one file, or in a file's name. */
export interface CanaryHit {
  readonly file: string;
  readonly canary: string;
  readonly form: string;
}

/**
 * Reads every byte of every file under `folder` (SQLite's `-wal` and `-shm` included) and every
 * file name, and reports each canary form it finds. Returns the files it scanned, so a test can
 * check that the side files it expects were really there.
 */
export async function scanForCanaries(folder: string, canaries: readonly string[]) {
  const files = await filesUnder(folder);
  const hits: CanaryHit[] = [];
  for (const file of files) {
    const name = relative(folder, file);
    const bytes = Buffer.concat([await readFile(file), Buffer.from(name)]);
    for (const canary of canaries) {
      for (const [form, needle] of canaryForms(canary)) {
        if (bytes.includes(needle)) hits.push({ file: name, canary, form });
      }
    }
  }
  return { files: files.map((file) => relative(folder, file)), hits };
}
