import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { aaError, BlobId, ExportName, err, ok, type Result } from "@aa/core";
import { readEncryptedFile, writeEncryptedFile } from "#src/encrypted-file.ts";
import { ioError } from "#src/io-error.ts";
import type { StoreKeys } from "#src/keys.ts";

/**
 * The engagement's exports (BUILD-SPEC, Architecture: `exports/` stays encrypted until
 * `aa export --out`). Each is `exports/<blob-id>.enc`, a random name as an evidence copy has,
 * sealed under HKDF(DK, `file/<blob-id>`). Its name (an `ExportName`) is sealed inside with its
 * content, as `<name>\n<bytes>`, so the folder shows only how many exports there are. Writing an
 * export removes the earlier ones of its name; reading takes the newest of each name.
 */

/** One export, decrypted. */
export interface StoredExport {
  readonly name: ExportName;
  readonly bytes: Uint8Array;
}

const NEWLINE = 0x0a;
/** `<blob-id>.enc`, and `.partial` for a write that has not finished (atomic-file.ts). */
const EXPORT_FILE = /^(?<id>[^.]+)\.enc(?<partial>\.partial)?$/;

const FOREIGN_FILE = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The engagement's exports folder holds a file aa did not write",
);
const NOT_AN_EXPORT = aaError(
  "SECURITY_TAMPER_DETECTED",
  "An encrypted export does not hold an export aa wrote",
);
const writeFailed = ioError("Writing an export failed");
const listFailed = ioError("Reading the engagement's exports folder failed");

const frame = (name: ExportName, bytes: Uint8Array): Uint8Array => {
  const head = new TextEncoder().encode(`${name}\n`);
  const framed = new Uint8Array(head.byteLength + bytes.byteLength);
  framed.set(head);
  framed.set(bytes, head.byteLength);
  return framed;
};

function unframe(framed: Uint8Array): Result<StoredExport> {
  const end = framed.indexOf(NEWLINE);
  const name = ExportName.safeParse(new TextDecoder().decode(framed.subarray(0, Math.max(end, 0))));
  if (end < 0 || !name.success) return err(NOT_AN_EXPORT);
  return ok({ name: name.data, bytes: framed.slice(end + 1) });
}

/** The ids of the exports in `folder`, oldest first; a write left `.partial` is skipped. */
async function exportIds(folder: string): Promise<Result<BlobId[]>> {
  let names: string[];
  try {
    names = await readdir(folder);
  } catch (cause) {
    return err(listFailed(cause));
  }
  const ids: BlobId[] = [];
  for (const name of names) {
    const match = EXPORT_FILE.exec(name);
    const id = BlobId.safeParse(match?.groups?.id);
    if (!id.success) return err(FOREIGN_FILE);
    if (match?.groups?.partial === undefined) ids.push(id.data);
  }
  return ok(ids.sort());
}

async function readOne(folder: string, keys: StoreKeys, id: BlobId): Promise<Result<StoredExport>> {
  const key = await keys.fileKey(id);
  if (!key.ok) return key;
  const pieces: Uint8Array[] = [];
  const read = await readEncryptedFile(join(folder, `${id}.enc`), key.value, (chunk) => {
    pieces.push(chunk.slice());
  });
  if (!read.ok) return read;
  const framed = new Uint8Array(pieces.reduce((size, piece) => size + piece.byteLength, 0));
  pieces.reduce((offset, piece) => {
    framed.set(piece, offset);
    return offset + piece.byteLength;
  }, 0);
  return unframe(framed);
}

/** Every export in `folder` with its id, oldest first. */
async function readAll(
  folder: string,
  keys: StoreKeys,
): Promise<Result<(StoredExport & { readonly id: BlobId })[]>> {
  const ids = await exportIds(folder);
  if (!ids.ok) return ids;
  const all: (StoredExport & { readonly id: BlobId })[] = [];
  for (const id of ids.value) {
    const one = await readOne(folder, keys, id);
    if (!one.ok) return one;
    all.push({ id, ...one.value });
  }
  return ok(all);
}

/** The newest export of each name in `folder`, sorted by name. */
export async function readExports(
  folder: string,
  keys: StoreKeys,
): Promise<Result<StoredExport[]>> {
  const all = await readAll(folder, keys);
  if (!all.ok) return all;
  const newest = new Map(all.value.map(({ name, bytes }) => [name, { name, bytes }]));
  return ok([...newest.values()].sort((a, b) => (a.name < b.name ? -1 : 1)));
}

/** Encrypts `bytes` as the export `name` into `folder`, then removes its earlier versions. */
export async function writeExport(
  folder: string,
  keys: StoreKeys,
  name: ExportName,
  bytes: Uint8Array,
): Promise<Result<void>> {
  const id = BlobId.generate();
  const key = await keys.fileKey(id);
  if (!key.ok) return key;
  const framed = frame(name, bytes);
  const written = await writeEncryptedFile(
    join(folder, `${id}.enc`),
    key.value,
    (async function* () {
      yield framed;
    })(),
  );
  framed.fill(0);
  if (!written.ok) return written;
  const all = await readAll(folder, keys);
  if (!all.ok) return all;
  try {
    for (const old of all.value) {
      if (old.name === name && old.id !== id) await rm(join(folder, `${old.id}.enc`));
    }
  } catch (cause) {
    return err(writeFailed(cause));
  }
  return ok(undefined);
}
