import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromChecks, type SpikeItem } from "#src/result.ts";

/**
 * On macOS Bun uses the system SQLite unless `Database.setCustomSQLite(path)` is called before the
 * first Database opens. The spike runs a second pass with a Homebrew SQLite named here.
 */
export const CUSTOM_SQLITE_ENV = "AA_SPIKE_CUSTOM_SQLITE";

/** The runtime rules from BUILD-SPEC Data security, applied as the store will apply them. */
const PRAGMAS = [
  ["journal_mode", "WAL", "wal"],
  ["secure_delete", "ON", 1],
  ["temp_store", "MEMORY", 2],
  ["foreign_keys", "ON", 1],
] as const;

function applyPragmas(db: Database): Record<string, boolean> {
  const checks: Record<string, boolean> = {};
  for (const [name, value, expected] of PRAGMAS) {
    db.run(`PRAGMA ${name} = ${value}`);
    const row = db.query(`PRAGMA ${name}`).get() as Record<string, unknown> | null;
    checks[`${name}=${value}`] = row?.[name] === expected;
  }
  return checks;
}

/** Blinded tokens in a contentless FTS5 table that supports DELETE (SQLite 3.43+). */
function contentlessDelete(db: Database): boolean {
  db.run("CREATE VIRTUAL TABLE tokens USING fts5(tok, content='', contentless_delete=1)");
  const insert = db.prepare("INSERT INTO tokens(rowid, tok) VALUES (?, ?)");
  insert.run(1, "aaaaaaaaaaaaa bbbbbbbbbbbbb");
  insert.run(2, "bbbbbbbbbbbbb ccccccccccccc");
  insert.finalize();
  db.run("DELETE FROM tokens WHERE rowid = 1");
  const rows = db.query("SELECT rowid FROM tokens WHERE tokens MATCH 'bbbbbbbbbbbbb'").all();
  return rows.length === 1 && (rows[0] as { rowid: number }).rowid === 2;
}

function strictTable(db: Database): boolean {
  db.run("CREATE TABLE rows (id TEXT PRIMARY KEY, blob BLOB NOT NULL) STRICT");
  db.run("INSERT INTO rows VALUES ('r1', x'00')");
  return true;
}

function customLibrary(): string {
  const path = process.env[CUSTOM_SQLITE_ENV];
  if (!path) return "default library";
  Database.setCustomSQLite(path);
  return `custom library ${path}`;
}

/**
 * Windows keeps the database, `-wal` and `-shm` files locked while any statement is unfinalized, so
 * the store must finalize statements and close strictly before a folder can be deleted (`aa
 * destroy`). The first spike run found this as EBUSY; the folder removal is now its own check.
 */
function closeAndRemove(db: Database, dir: string): boolean {
  db.close(true);
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    return true;
  } catch {
    return false;
  }
}

export const sqliteItem: SpikeItem = {
  name: "sqlite-fts5",
  async run() {
    const library = customLibrary();
    const dir = mkdtempSync(join(tmpdir(), "aa-spike-"));
    const db = new Database(join(dir, "spike.sqlite"), { create: true, strict: true });
    let checks: Record<string, boolean> = {};
    let context = library;
    try {
      const version = (db.query("SELECT sqlite_version() AS v").get() as { v: string }).v;
      const options = db.query("PRAGMA compile_options").all() as { compile_options: string }[];
      const fts5Compiled = options.some((o) => o.compile_options === "ENABLE_FTS5");
      context = `SQLite ${version} (${library}); ENABLE_FTS5 in compile_options: ${fts5Compiled}`;
      checks = {
        ...applyPragmas(db),
        "STRICT table": strictTable(db),
        "FTS5 contentless_delete": contentlessDelete(db),
      };
    } finally {
      checks["folder removed after strict close"] = closeAndRemove(db, dir);
    }
    return fromChecks(checks, context);
  },
};
