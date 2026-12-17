import { Database } from "bun:sqlite";
import { lstat, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { aaError, err, fromPromise, ok, type Result } from "@aa/core";
import { PRAGMAS, pragma } from "#src/database.ts";
import { ioError } from "#src/io-error.ts";
import { fts5Available } from "#src/search-backend.ts";

/** What `aa doctor` learns about this SQLite. */
export interface SqliteProbe {
  readonly version: string;
  /** Whether the FTS5 keyword index can be used; without it the postings table is. */
  readonly fts5: boolean;
}

const sqliteMissing = (what: string) =>
  aaError("INTERNAL_IO", `This SQLite cannot do what the engagement database needs: ${what}`);

/** The settings every engagement database applies, less WAL, which an in-memory database lacks. */
const MEMORY_PRAGMAS = PRAGMAS.filter(([name]) => name !== "journal_mode");

/** True when a STRICT table refuses text in an INTEGER column, as STRICT must. */
function strictEnforced(db: Database): boolean {
  db.exec("CREATE TABLE temp.aa_strict_probe (n INTEGER) STRICT");
  try {
    db.exec("INSERT INTO temp.aa_strict_probe VALUES ('text')");
    return false;
  } catch {
    return true;
  }
}

/**
 * Checks, in an in-memory database (nothing reaches the disk), that this SQLite takes every
 * setting the engagement database needs (`secure_delete`, `temp_store=MEMORY`, `trusted_schema`
 * off, foreign keys) and enforces STRICT tables; reports its version and whether FTS5 is there.
 */
export function probeSqlite(): Result<SqliteProbe> {
  const db = new Database(":memory:", { strict: true });
  try {
    for (const [name, value, readBack] of MEMORY_PRAGMAS) {
      db.exec(`PRAGMA ${name} = ${value}`);
      if (pragma(db, name) !== readBack) return err(sqliteMissing(`PRAGMA ${name}`));
    }
    if (!strictEnforced(db)) return err(sqliteMissing("STRICT tables"));
    const version = String(db.query("SELECT sqlite_version()").values()[0]?.[0]);
    return ok({ version, fts5: fts5Available(db) });
  } catch (cause) {
    return err(aaError("INTERNAL_IO", "Probing SQLite failed", cause));
  } finally {
    db.close();
  }
}

const scanFailed = ioError("Reading the data folder's permissions failed");

/** Whether `mode` lets anyone but the owner in: any group or other bit set. */
export const isWiderThanPrivate = (mode: number): boolean => (mode & 0o077) !== 0;

/**
 * The folders and files under `dataRoot` (itself included) that other users can open: any
 * group or other permission bit (POSIX only; the store makes folders 0700 and files 0600). Paths come back relative to the data root, `.` for the root. Links are not followed.
 * A missing data root is null: nothing has been made yet.
 */
export async function widePaths(dataRoot: string): Promise<Result<readonly string[] | null>> {
  const root = await lstat(dataRoot).catch((cause: unknown) => cause as NodeJS.ErrnoException);
  if (root instanceof Error) return root.code === "ENOENT" ? ok(null) : err(scanFailed(root));
  const listed = await fromPromise(readdir(dataRoot, { recursive: true }), scanFailed);
  if (!listed.ok) return listed;
  const wide: string[] = isWiderThanPrivate(root.mode) ? ["."] : [];
  for (const name of listed.value.toSorted()) {
    const path = join(dataRoot, name);
    const stat = await lstat(path).catch(() => null);
    if (stat === null || stat.isSymbolicLink()) continue;
    if (isWiderThanPrivate(stat.mode)) wide.push(relative(dataRoot, path));
  }
  return ok(wide);
}
