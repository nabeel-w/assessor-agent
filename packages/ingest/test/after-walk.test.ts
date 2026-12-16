import { describe, expect, test } from "bun:test";
import { appendFile, open, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import { BlobId, err } from "@aa/core";
import { evidenceParser } from "#src/index.ts";
import { copyStream, hashStream } from "#src/source.ts";
import {
  evidenceFolder,
  ingest,
  ingestEngagement,
  storedFiles,
  textParser,
} from "./support/engagement.ts";

/**
 * Whatever replaces a found file after the walk (BUILD-SPEC defaults 4 and 7): ingest reads only
 * the regular file the walk found, never through a link, never waits on a pipe and never reads
 * more than the parse limit whole. The first file's parse changes the tree; ingest then reads the
 * rest of the files the walk found before the change.
 */

const POSIX = process.platform !== "win32";
const LIMIT = 100;
const SECRET = "Synthetic text from outside the evidence folder";

/** Runs ingest on `files`, calling `change(root)` once, while the first file is parsed. */
async function ingestChangedAfterWalk(
  files: Record<string, string>,
  change: (root: string, outside: string) => Promise<void>,
) {
  const engagement = await ingestEngagement();
  const root = await evidenceFolder({ "a.txt": "Synthetic first file", ...files });
  const outside = await evidenceFolder({ "secret.txt": SECRET, "x.txt": SECRET }, "outside");
  const text = textParser(LIMIT);
  let changed = false;
  const parse = evidenceParser(async (job) => {
    if (!changed) {
      changed = true;
      await change(root, outside);
    }
    return text.parse(job);
  }, LIMIT);
  const report = unwrap(await ingest(engagement, root, { parse }));
  return { engagement, root, report, calls: text.calls };
}

describe("ingestEvidence: a file replaced after the walk", () => {
  test.if(POSIX)("a link put in a file's place is not followed", async () => {
    const { engagement, report, calls } = await ingestChangedAfterWalk(
      { "z.txt": "Synthetic" },
      async (root, outside) => {
        await rm(join(root, "z.txt"));
        await symlink(join(outside, "secret.txt"), join(root, "z.txt"));
      },
    );
    expect(report.problems).toEqual([
      { path: "evidence/z.txt", status: "not_stored", reason: "not_regular" },
    ]);
    expect(calls).not.toContain(SECRET);
    expect([...(await storedFiles(engagement)).keys()]).toEqual(["evidence/a.txt"]);
    expect(await readdir(engagement.store.paths.evidence)).toHaveLength(1);
  });

  test.if(POSIX)("a link put in a folder's place is not read through", async () => {
    const { engagement, report, calls } = await ingestChangedAfterWalk(
      { "zdir/x.txt": "Synthetic" },
      async (root, outside) => {
        await rename(join(root, "zdir"), join(dirname(root), "moved"));
        await symlink(outside, join(root, "zdir"));
      },
    );
    expect(report.problems).toEqual([
      { path: "evidence/zdir/x.txt", status: "not_stored", reason: "changed_while_reading" },
    ]);
    expect(calls).not.toContain(SECRET);
    expect([...(await storedFiles(engagement)).keys()]).toEqual(["evidence/a.txt"]);
  });

  test.if(POSIX)(
    "a pipe put in a file's place is refused at once, not waited on",
    async () => {
      const { report } = await ingestChangedAfterWalk({ "z.txt": "Synthetic" }, async (root) => {
        await rm(join(root, "z.txt"));
        expect(Bun.spawnSync(["mkfifo", join(root, "z.txt")]).exitCode).toBe(0);
      });
      expect(report.problems).toEqual([
        { path: "evidence/z.txt", status: "not_stored", reason: "not_regular" },
      ]);
    },
    10_000,
  );

  test("another file put in a file's place is not read", async () => {
    const { engagement, report, calls } = await ingestChangedAfterWalk(
      { "z.txt": "Synthetic" },
      async (root) => {
        // Written beside it first, so it cannot reuse the inode of the file it replaces.
        await writeFile(join(root, "z.new"), SECRET);
        await rename(join(root, "z.new"), join(root, "z.txt"));
      },
    );
    expect(report.problems).toEqual([
      { path: "evidence/z.txt", status: "not_stored", reason: "changed_while_reading" },
    ]);
    expect(calls).not.toContain(SECRET);
    expect((await storedFiles(engagement)).size).toBe(1);
  });

  test("a file that grew past the parse limit is not read whole; the next run streams it", async () => {
    const grown = "synthetic ".repeat(LIMIT);
    const { engagement, root, report, calls } = await ingestChangedAfterWalk(
      { "z.txt": "Synthetic", "y.txt": "Synthetic small" },
      async (folder) => {
        await appendFile(join(folder, "z.txt"), grown);
        await appendFile(join(folder, "y.txt"), " and a little more");
      },
    );
    expect(report).toMatchObject({ complete: true, stored: 2 });
    expect(report.problems).toEqual([
      { path: "evidence/z.txt", status: "not_stored", reason: "changed_while_reading" },
    ]);
    // A file that grew within the limit is taken as it is when opened.
    expect(calls).toContain("Synthetic small and a little more");

    const again = unwrap(await ingest(engagement, root, { parse: textParser(LIMIT).parse }));
    expect(again).toMatchObject({ stored: 1, unchanged: 2 });
    expect(again.problems).toEqual([
      { path: "evidence/z.txt", status: "failed", reason: "input_too_large" },
    ]);
  });
});

describe("a large original read as a stream", () => {
  test("is read no further than its size when opened plus one byte", async () => {
    const engagement = await ingestEngagement();
    const root = await evidenceFolder({ "big.txt": "synthetic ".repeat(50) });
    const handle = await open(join(root, "big.txt"), "r");
    try {
      // As if it grew by 10 bytes after it was opened.
      const original = { handle, sizeBytes: 490 };
      expect(await hashStream(original)).toEqual(err("changed_while_reading"));
      const blobId = BlobId.generate();
      const copied = await copyStream(engagement.store, blobId, original, "0".repeat(64));
      expect(copied).toEqual({ kind: "source_failed", reason: "changed_while_reading" });
      expect(await readdir(engagement.store.paths.evidence)).toEqual([]);
      const whole = { handle, sizeBytes: 500 };
      expect((await hashStream(whole)).ok).toBe(true);
    } finally {
      await handle.close();
    }
  });
});
