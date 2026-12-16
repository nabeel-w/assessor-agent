import { describe, expect, test } from "bun:test";
import { constants } from "node:fs";
import { open, realpath, rename, symlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import type { IngestProblem } from "@aa/core";
import { FD_PATHS, reachedThrough, type WalkHooks } from "#src/folders.ts";
import { evidenceParser } from "#src/index.ts";
import {
  evidenceFolder,
  ingest,
  ingestEngagement,
  storedFiles,
  textParser,
} from "./support/engagement.ts";

/**
 * A folder swapped for a link while the walk runs (BUILD-SPEC default 4): the walk's hooks swap
 * `zzzdir` at a set point between listing and descending, so the race is won every time. Whatever
 * the point, nothing from outside the evidence folder is parsed or stored. Each case runs both
 * ways the walk lists folders: through handles (Linux) and by path (macOS, Windows).
 */

const POSIX = process.platform !== "win32";
const SECRET = "Synthetic text from outside the evidence folder";
const INSIDE = "Synthetic text inside zzzdir";

const MODES = [
  { name: "through handles", portable: false, runs: POSIX && FD_PATHS },
  { name: "by path", portable: true, runs: POSIX },
] as const;

type Point = "beforeList" | "afterList";

/**
 * Ingests a folder holding `a.txt` and `zzzdir/in.txt`. When the walk reaches `point` for the
 * folder `at` (relative to the root), `zzzdir` is moved away and a link to a folder outside put
 * in its place; `restore`, when set, moves it back while the first file is parsed.
 */
async function swapDuringWalk(portable: boolean, at: string, point: Point, restore = false) {
  const engagement = await ingestEngagement();
  const root = await evidenceFolder({ "a.txt": "Synthetic first file", "zzzdir/in.txt": INSIDE });
  const outside = await evidenceFolder({ "in.txt": SECRET, "secret.txt": SECRET }, "outside");
  const real = await realpath(root);
  const folder = join(real, "zzzdir");
  const moved = join(dirname(real), "moved");
  const swap = async () => {
    await rename(folder, moved);
    await symlink(outside, folder);
  };
  const target = join(real, at);
  const hooks: WalkHooks = {
    [point]: async (path: string) => {
      if (path === target) await swap();
    },
  };
  const text = textParser();
  let restored = !restore;
  const parse = evidenceParser(async (job) => {
    if (!restored) {
      restored = true;
      await rename(folder, join(dirname(real), "link"));
      await rename(moved, folder);
    }
    return text.parse(job);
  }, text.parse.maxInputBytes);
  const report = unwrap(
    await ingest(engagement, root, { parse, walkTesting: { hooks, portable } }),
  );
  const stored = await storedFiles(engagement);
  // Nothing from outside was parsed or stored, whatever happened to the file under zzzdir.
  expect(text.calls).not.toContain(SECRET);
  expect(stored.get("evidence/zzzdir/secret.txt")).toBeUndefined();
  return { report, stored, calls: text.calls };
}

const changedFolder: IngestProblem = {
  path: "evidence/zzzdir",
  status: "not_stored",
  reason: "changed_while_reading",
  folder: true,
};
const changedFile: IngestProblem = {
  path: "evidence/zzzdir/in.txt",
  status: "not_stored",
  reason: "changed_while_reading",
};

for (const mode of MODES) {
  describe(`walkEvidence ${mode.name}: a folder swapped for a link during the walk`, () => {
    test.if(mode.runs)("after its parent is listed: the folder is refused", async () => {
      const { report, stored } = await swapDuringWalk(mode.portable, ".", "afterList");
      expect(report.problems).toEqual([changedFolder]);
      expect([...stored.keys()]).toEqual(["evidence/a.txt"]);
      expect(report.complete).toBe(true);
    });

    test.if(mode.runs)("after it is listed: its files are not read", async () => {
      const { report, stored } = await swapDuringWalk(mode.portable, "zzzdir", "afterList");
      expect(report.problems).toEqual([changedFile]);
      expect([...stored.keys()]).toEqual(["evidence/a.txt"]);
    });

    test.if(mode.runs)("while it is listed: neither it nor its files are read", async () => {
      const { report, stored } = await swapDuringWalk(mode.portable, "zzzdir", "beforeList");
      // Through handles, the folder opened is listed and its file then refused at its path;
      // by path, the second `lstat` finds the link and the folder is refused.
      expect(report.problems).toEqual([mode.portable ? changedFolder : changedFile]);
      expect([...stored.keys()]).toEqual(["evidence/a.txt"]);
    });

    test.if(mode.runs)("swapped and put back before it is read: only its own file", async () => {
      const { report, stored, calls } = await swapDuringWalk(
        mode.portable,
        "zzzdir",
        "afterList",
        true,
      );
      if (mode.portable) {
        // By path, the walk examined the file through the link, so it is another file now.
        expect(report.problems).toEqual([changedFile]);
      } else {
        // Through handles, the walk examined the folder's own file, which is read back.
        expect(report.problems).toEqual([]);
        expect(calls).toContain(INSIDE);
        expect(stored.has("evidence/zzzdir/in.txt")).toBe(true);
      }
    });
  });
}

describe("reachedThrough", () => {
  test.if(POSIX && FD_PATHS)(
    "through handles, a file whose folder moved is not at its found path",
    async () => {
      const root = await realpath(await evidenceFolder({ "zzzdir/in.txt": INSIDE }));
      const path = join(root, "zzzdir", "in.txt");
      const handle = await open(path, constants.O_RDONLY);
      try {
        expect(await reachedThrough(handle, path, [], true)).toBe(true);
        await rename(join(root, "zzzdir"), join(root, "elsewhere"));
        // No folder identities to check: only the handle's own path tells.
        expect(await reachedThrough(handle, path, [], false)).toBe(true);
        expect(await reachedThrough(handle, path, [], true)).toBe(false);
      } finally {
        await handle.close();
      }
    },
  );
});
