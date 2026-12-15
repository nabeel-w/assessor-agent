import { describe, expect, test } from "bun:test";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { BlobId, EngagementId } from "@aa/core";
import { openDatabase, pragma } from "#src/database.ts";
import { engagementPaths, ensureFolders, evidencePath } from "#src/layout.ts";
import { errorCode, newStore, tempDataRoot, unwrap } from "./support/session.ts";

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
