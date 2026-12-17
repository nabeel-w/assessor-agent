import { Database } from "bun:sqlite";
import { chmodSync, closeSync, existsSync, openSync } from "node:fs";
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
export const PRAGMAS: readonly (readonly [
  name: string,
  value: string,
  readBack: string | number,
])[] = [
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
const NO_DATABASE = aaError("USER_NOT_FOUND", "There is no engagement with this id");
const checkpointFailed = ioError("Checkpointing the engagement database failed");
const CHECKPOINT_BUSY = aaError("INTERNAL_IO", "The engagement database checkpoint was blocked");

/** The value SQLite reports for a pragma. */
export const pragma = (db: Database, name: string): unknown =>
  db.query(`PRAGMA ${name}`).values()[0]?.[0];

/**
 * Sets the database and its side files to 0600 (POSIX). SQLite gives a new `-wal` or `-shm` the
 * database file's mode, so this runs before opening, for the database and any side files a crash
 * left, and again after, for the side files the connection made.
 */
function restrictDatabaseModes(path: string): void {
  if (process.platform === "win32") return;
  for (const file of [path, `${path}-wal`, `${path}-shm`]) {
    try {
      chmodSync(file, FILE_MODE);
    } catch (cause) {
      if ((cause as { code?: unknown } | null)?.code !== "ENOENT") throw cause;
    }
  }
}

/** Opens (creating it 0600 if missing) the database and applies every setting, or fails. */
export function openDatabase(path: string): Result<Database> {
  let db: Database | undefined;
  try {
    closeSync(openSync(path, "a", FILE_MODE));
    restrictDatabaseModes(path);
    db = new Database(path, { readwrite: true, create: false, strict: true });
    for (const [name, value, readBack] of PRAGMAS) {
      db.exec(`PRAGMA ${name} = ${value}`);
      if (pragma(db, name) !== readBack) {
        db.close();
        return err(PRAGMA_FAILED);
      }
    }
    restrictDatabaseModes(path);
    return ok(db);
  } catch (cause) {
    db?.close();
    return err(openFailed(cause));
  }
}

/**
 * Opens an existing database read-only, with no key and no write (`aa audit verify`), and with
 * `trusted_schema=OFF`, so a changed file's views and triggers cannot call functions. A missing
 * database is USER_NOT_FOUND; it is never created.
 */
export function openDatabaseReadOnly(path: string): Result<Database> {
  if (!existsSync(path)) return err(NO_DATABASE);
  let db: Database | undefined;
  try {
    db = new Database(path, { readonly: true, create: false, strict: true });
    db.exec("PRAGMA trusted_schema = OFF");
    if (pragma(db, "trusted_schema") === 0) return ok(db);
    db.close();
    return err(PRAGMA_FAILED);
  } catch (cause) {
    db?.close();
    return err(openFailed(cause));
  }
}

/**
 * Copies the WAL into the database file and truncates it. SQLite reports a checkpoint that a
 * reader or writer blocked with `busy = 1` instead of an error; that is INTERNAL_IO too.
 */
export function checkpoint(db: Database): Result<void> {
  try {
    const [busy] = db.query("PRAGMA wal_checkpoint(TRUNCATE)").values()[0] ?? [1];
    return busy === 0 ? ok(undefined) : err(CHECKPOINT_BUSY);
  } catch (cause) {
    return err(checkpointFailed(cause));
  }
}
