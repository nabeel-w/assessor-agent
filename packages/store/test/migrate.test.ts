import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { openDatabase } from "#src/database.ts";
import { MIGRATIONS, SEARCH_INDEX_TABLES, VECTOR_INDEX_TABLES } from "#src/index.ts";
import { type Migration, migrate, schemaVersion } from "#src/migrate.ts";
import { TABLES } from "#src/tables.ts";
import { errorCode, tempDataRoot, unwrap } from "./support/session.ts";

const tableNames = (db: Database): string[] =>
  db
    .query("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
    .values()
    .map(([name]) => String(name));

/** Every table of the newest schema: the record tables and the two indexes' own. */
const ALL_TABLES = [
  ...TABLES.map((table) => table.table),
  ...SEARCH_INDEX_TABLES,
  ...VECTOR_INDEX_TABLES,
].sort();

const freshDb = async (): Promise<Database> =>
  unwrap(openDatabase(join(await tempDataRoot(), "db.sqlite")));

/** Three steps for exercising the runner: each adds one table. */
const STEPS: readonly Migration[] = [1, 2, 3].map((version) => ({
  version,
  up: [`CREATE TABLE t${version} (id TEXT PRIMARY KEY) STRICT`],
  down: [`DROP TABLE t${version}`],
}));

describe("the engagement schema migrations", () => {
  test("go up to the newest version and record it", async () => {
    const db = await freshDb();
    expect(schemaVersion(db)).toBe(0);
    expect(unwrap(migrate(db, MIGRATIONS))).toBe(MIGRATIONS.length);
    expect(schemaVersion(db)).toBe(MIGRATIONS.length);
    expect(tableNames(db)).toEqual(ALL_TABLES);
  });

  test("go down to an empty database and up again", async () => {
    const db = await freshDb();
    unwrap(migrate(db, MIGRATIONS));
    expect(unwrap(migrate(db, MIGRATIONS, 0))).toBe(0);
    expect(schemaVersion(db)).toBe(0);
    expect(tableNames(db)).toEqual([]);
    expect(db.query("SELECT name FROM sqlite_schema").values()).toEqual([]);
    unwrap(migrate(db, MIGRATIONS));
    expect(tableNames(db)).toEqual(ALL_TABLES);
  });

  test("are idempotent at the newest version", async () => {
    const db = await freshDb();
    unwrap(migrate(db, MIGRATIONS));
    expect(unwrap(migrate(db, MIGRATIONS))).toBe(MIGRATIONS.length);
  });

  test("create only STRICT tables", async () => {
    const db = await freshDb();
    unwrap(migrate(db, MIGRATIONS));
    const strict = db
      .query(
        "SELECT name, strict FROM pragma_table_list WHERE schema = 'main' AND name NOT LIKE 'sqlite_%'",
      )
      .all() as { name: string; strict: number }[];
    expect(strict).toHaveLength(ALL_TABLES.length);
    for (const table of strict) expect(table.strict).toBe(1);
  });

  test("declare exactly the columns each table codec derives from its core schema", async () => {
    const db = await freshDb();
    unwrap(migrate(db, MIGRATIONS));
    for (const table of TABLES) {
      const declared = db
        .query(`SELECT name, type, "notnull" FROM pragma_table_info('${table.table}')`)
        .all() as {
        name: string;
        type: string;
        notnull: number;
      }[];
      expect(declared.map((column) => column.name)).toEqual(
        table.columns.map((column) => column.name),
      );
      for (const column of table.columns) {
        const sql = declared.find((entry) => entry.name === column.name);
        if (column.encrypted) expect(sql).toMatchObject({ type: "BLOB", notnull: 1 });
        else expect(["TEXT", "INTEGER"]).toContain(sql?.type ?? "");
      }
    }
  });
});

describe("the migration runner", () => {
  test("steps up and down through every version, one at a time", async () => {
    const db = await freshDb();
    expect(unwrap(migrate(db, STEPS, 2))).toBe(2);
    expect(tableNames(db)).toEqual(["t1", "t2"]);
    expect(unwrap(migrate(db, STEPS))).toBe(3);
    expect(tableNames(db)).toEqual(["t1", "t2", "t3"]);
    expect(unwrap(migrate(db, STEPS, 1))).toBe(1);
    expect(tableNames(db)).toEqual(["t1"]);
    expect(schemaVersion(db)).toBe(1);
  });

  test("rolls a failed step back and stays at the version before it", async () => {
    const db = await freshDb();
    const broken: Migration[] = [
      ...STEPS.slice(0, 2),
      { version: 3, up: ["CREATE TABLE t3 (id TEXT) STRICT", "NOT VALID SQL"], down: [] },
    ];
    expect(errorCode(migrate(db, broken))).toBe("INTERNAL_IO");
    expect(schemaVersion(db)).toBe(2);
    expect(tableNames(db)).toEqual(["t1", "t2"]);
  });

  test("refuses a database written by a newer version, leaving it as it is", async () => {
    const db = await freshDb();
    unwrap(migrate(db, STEPS));
    expect(errorCode(migrate(db, STEPS.slice(0, 2)))).toBe("USER_CONFLICT");
    expect(schemaVersion(db)).toBe(3);
  });

  test("refuses a target that is not a known version", async () => {
    const db = await freshDb();
    for (const target of [-1, 4, 1.5, Number.NaN]) {
      expect(errorCode(migrate(db, STEPS, target))).toBe("USER_INVALID_ARGUMENT");
    }
    expect(schemaVersion(db)).toBe(0);
  });

  test("throws on a migration list that is not numbered 1, 2, 3, as a programmer error", async () => {
    const db = await freshDb();
    expect(() => migrate(db, [STEPS[1] as Migration])).toThrow(TypeError);
    expect(() => migrate(db, [STEPS[0] as Migration, STEPS[2] as Migration])).toThrow(TypeError);
  });

  test("works on an in-memory database too", () => {
    const db = new Database(":memory:");
    expect(unwrap(migrate(db, STEPS))).toBe(3);
  });
});
