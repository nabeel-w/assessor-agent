import { Database } from "bun:sqlite";
import { closeSync, openSync } from "node:fs";
import { aaError, err, ok, type Result } from "@aa/core";
import { ioError } from "#src/io-error.ts";
import { FILE_MODE } from "#src/layout.ts";

/**
 * Connection settings (BUILD-SPEC, Runtime rules), each read back after it is set:
 * - `journal_mode=WAL`, `secure_delete=ON` (freed pages are zeroed), `temp_store=MEMORY` (sorts and
 *   temporary tables never reach a temp file) and foreign keys on, as the spec says;
 * - `trusted_schema=OFF`, so views and triggers in a changed database file cannot call functions;
 * - an 8 MiB page cache and a 64 MiB cap on the WAL left after a checkpoint, for the memory and
 *   disk budget (principle P6).
 * Tables are STRICT; the migrations declare them so.
 */
const PRAGMAS: readonly (readonly [name: string, value: string, readBack: string | number])[] = [
  ["journal_mode", "WAL", "wal"],
  ["secure_delete", "ON", 1],
  ["temp_store", "MEMORY", 2],
  ["foreign_keys", "ON", 1],
  ["trusted_schema", "OFF", 0],
  ["cache_size", "-8192", -8192],
  ["journal_size_limit", "67108864", 67_108_864],
];

const openFailed = ioError("Opening the engagement database failed");
const PRAGMA_FAILED = aaError("INTERNAL_IO", "The engagement database refused a required setting");

/** The value SQLite reports for a pragma. */
export const pragma = (db: Database, name: string): unknown =>
  db.query(`PRAGMA ${name}`).values()[0]?.[0];

/** Opens (creating it 0600 if missing) the database and applies every setting, or fails. */
export function openDatabase(path: string): Result<Database> {
  let db: Database | undefined;
  try {
    closeSync(openSync(path, "a", FILE_MODE));
    db = new Database(path, { readwrite: true, create: false, strict: true });
    for (const [name, value, readBack] of PRAGMAS) {
      db.exec(`PRAGMA ${name} = ${value}`);
      if (pragma(db, name) !== readBack) {
        db.close();
        return err(PRAGMA_FAILED);
      }
    }
    return ok(db);
  } catch (cause) {
    db?.close();
    return err(openFailed(cause));
  }
}
