import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { chmod, stat } from "node:fs/promises";
import { join } from "node:path";
import { BlobId, EngagementId } from "@aa/core";
import { openDatabase, pragma } from "#src/database.ts";
import { engagementPaths, ensureFolders, evidencePath } from "#src/layout.ts";
import { openStore } from "#src/store.ts";
import { errorCode, newSession, newStore, tempDataRoot, unwrap } from "./support/session.ts";

const posix = process.platform !== "win32";
const mode = async (path: string) => (await stat(path)).mode & 0o777;

describe("engagement folder layout", () => {
  test("puts every part of the engagement under engagements/<id>", () => {
    const id = EngagementId.generate();
    const paths = unwrap(engagementPaths(join("data"), id));
    const root = join("data", "engagements", id);
    expect(paths).toEqual({
      root,
      manifest: join(root, "engagement.toml"),
      destroying: join(root, "engagement.toml.destroying"),
      database: join(root, "db.sqlite"),
      evidence: join(root, "evidence"),
      exports: join(root, "exports"),
      audit: join(root, "audit"),
      seal: join(root, "audit", "seal.json"),
      temp: join(root, "tmp"),
    });
    const blobId = BlobId.generate();
    expect(unwrap(evidencePath(paths, blobId))).toBe(join(root, "evidence", `${blobId}.enc`));
  });

  test("refuses ids that are not lowercase UUIDv7s, so no path can leave the folder", () => {
    for (const bad of ["../x", "", EngagementId.generate().toUpperCase(), "a/b"]) {
      expect(errorCode(engagementPaths("data", bad))).toBe("USER_INVALID_ARGUMENT");
    }
    const paths = unwrap(engagementPaths("data", EngagementId.generate()));
    for (const bad of ["../../engagement", `${BlobId.generate()}/x`, "blob"]) {
      expect(errorCode(evidencePath(paths, bad))).toBe("USER_INVALID_ARGUMENT");
    }
  });

  test.if(posix)("creates the folders private to the user (0700)", async () => {
    const paths = unwrap(engagementPaths(await tempDataRoot(), EngagementId.generate()));
    unwrap(await ensureFolders(paths));
    unwrap(await ensureFolders(paths));
    for (const folder of [paths.root, paths.evidence, paths.exports, paths.audit, paths.temp]) {
      expect(await mode(folder)).toBe(0o700);
    }
  });

  test("reports a folder that cannot be created as INTERNAL_IO", async () => {
    const root = await tempDataRoot();
    await Bun.write(join(root, "engagements"), "a file where a folder should be");
    const paths = unwrap(engagementPaths(root, EngagementId.generate()));
    expect(errorCode(await ensureFolders(paths))).toBe("INTERNAL_IO");
  });
});

describe("database settings", () => {
  test("every required pragma is in force", async () => {
    const db = unwrap(openDatabase(join(await tempDataRoot(), "db.sqlite")));
    expect(pragma(db, "journal_mode")).toBe("wal");
    expect(pragma(db, "secure_delete")).toBe(1);
    expect(pragma(db, "temp_store")).toBe(2);
    expect(pragma(db, "foreign_keys")).toBe(1);
    expect(pragma(db, "trusted_schema")).toBe(0);
    expect(pragma(db, "cache_size")).toBe(-8192);
    db.close();
  });

  test("a path that cannot be opened is INTERNAL_IO, not a throw", async () => {
    const missing = join(await tempDataRoot(), "no-such-folder", "db.sqlite");
    expect(errorCode(openDatabase(missing))).toBe("INTERNAL_IO");
  });

  test.if(posix)("the database and its side files are private to the user (0600)", async () => {
    const { store } = await newStore();
    const db = store.paths.database;
    for (const path of [db, `${db}-wal`, `${db}-shm`]) expect(await mode(path)).toBe(0o600);
    unwrap(await store.close());
  });
});

describe("modes and checkpoints of an existing engagement", () => {
  test.if(posix)("a folder and database made wider are made private again on open", async () => {
    const session = await newSession();
    const root = await tempDataRoot();
    const first = unwrap(await openStore(root, session));
    const { paths } = first;
    unwrap(await first.close());
    for (const folder of [paths.root, paths.evidence, paths.temp]) await chmod(folder, 0o755);
    await chmod(paths.database, 0o644);
    const reopened = unwrap(await openStore(root, session));
    for (const folder of [paths.root, paths.evidence, paths.exports, paths.audit, paths.temp]) {
      expect(await mode(folder)).toBe(0o700);
    }
    const db = paths.database;
    for (const path of [db, `${db}-wal`, `${db}-shm`]) expect(await mode(path)).toBe(0o600);
    unwrap(await reopened.close());
  });

  test("a checkpoint blocked by a reader is INTERNAL_IO, and a failed close can be retried", async () => {
    const { store } = await newStore();
    const reader = new Database(store.paths.database, { readonly: true });
    reader.exec("BEGIN");
    reader.query("SELECT count(*) FROM engagement").get();
    expect(errorCode(store.checkpoint())).toBe("INTERNAL_IO");
    expect(errorCode(await store.close())).toBe("INTERNAL_IO");
    reader.exec("COMMIT");
    reader.close();
    unwrap(await store.close());
    unwrap(await store.close());
  });
});
