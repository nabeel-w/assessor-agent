import { describe, expect, test } from "bun:test";
import { cp, mkdir, rename, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import type { SealProblemKind } from "@aa/core";
import { sha256Of } from "@aa/crypto";
import { tempDataRoot } from "@aa/store/testing";
import fc from "fast-check";
import { sealEngagement, verifySealedPack } from "#src/index.ts";
import { sealable } from "./support.ts";

/** One sealed pack, then a fresh copy of it for each tamper. */
const engagement = await sealable();
unwrap(await sealEngagement(engagement.input));
unwrap(await engagement.store.close());
const scratch = await tempDataRoot();
const FILES = [
  "manifest.json",
  "audit/entries.jsonl",
  "exports/controls-matrix.xlsx",
  "exports/controls-matrix.csv",
];

const copy = async (): Promise<string> => {
  const target = join(scratch, Bun.randomUUIDv7());
  await cp(engagement.out, target, { recursive: true });
  return target;
};

/** The first problem verify finds in a copy changed by `change`, checked against the key. */
async function problemAfter(change: (pack: string) => Promise<unknown>) {
  const pack = await copy();
  await change(pack);
  const report = unwrap(await verifySealedPack(pack, engagement));
  return report.status === "tampered" ? report.problem : null;
}

const expectProblem = (kind: SealProblemKind, path: string | null) => ({ kind, path });

describe("checking a sealed pack", () => {
  test("the untouched pack is intact", async () => {
    expect(await problemAfter(async () => undefined)).toBeNull();
  });

  test("any flipped bit in any file is detected", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...FILES),
        fc.nat(),
        fc.integer({ min: 1, max: 255 }),
        async (name, at, mask) => {
          const problem = await problemAfter(async (pack) => {
            const path = join(pack, name);
            const bytes = await Bun.file(path).bytes();
            const index = at % bytes.length;
            bytes[index] = (bytes[index] ?? 0) ^ mask;
            await Bun.write(path, bytes);
          });
          expect(problem).not.toBeNull();
          if (name !== "manifest.json")
            expect(problem).toEqual(expectProblem("file_changed", name));
        },
      ),
      { numRuns: 40 },
    );
  });

  test("a newline in the manifest turned into a tab is detected", async () => {
    // fast-check found this one: the JSON reads the same, so only the exact text catches it.
    const problem = await problemAfter(async (pack) => {
      const path = join(pack, "manifest.json");
      await Bun.write(path, (await Bun.file(path).text()).replace("\n", "\t"));
    });
    expect(problem).toEqual(expectProblem("manifest_malformed", null));
  });

  test("a file cut short, emptied or extended is detected", async () => {
    const name = "exports/controls-matrix.xlsx";
    for (const edit of [
      (text: string) => text.slice(0, -1),
      () => "",
      (text: string) => `${text}x`,
    ]) {
      const problem = await problemAfter(async (pack) => {
        const path = join(pack, name);
        await Bun.write(path, edit(await Bun.file(path).text()));
      });
      expect(problem).toEqual(expectProblem("file_changed", name));
    }
  });

  test("a missing, renamed or added file is detected", async () => {
    const gone = "exports/controls-matrix.csv";
    expect(await problemAfter((pack) => rm(join(pack, gone)))).toEqual(
      expectProblem("file_missing", gone),
    );
    const moved = await problemAfter((pack) =>
      rename(join(pack, gone), join(pack, "exports/controls-matrix-final.csv")),
    );
    expect(moved).toEqual(expectProblem("file_missing", gone));
    const added = await problemAfter(async (pack) => {
      await mkdir(join(pack, "exports/extra"));
      await Bun.write(join(pack, "exports/extra/note.txt"), "synthetic");
    });
    expect(added).toEqual(expectProblem("file_unlisted", "exports/extra/note.txt"));
  });

  /** Windows needs a privilege to make a symbolic link. */
  test.if(process.platform !== "win32")(
    "a symbolic link is never followed: it is reported as unlisted",
    async () => {
      const problem = await problemAfter((pack) =>
        symlink(join(pack, "manifest.json"), join(pack, "exports/link.json")),
      );
      expect(problem).toEqual(expectProblem("file_unlisted", "exports/link.json"));
    },
  );

  test("a missing, malformed or re-written manifest is detected", async () => {
    const manifest = (pack: string) => join(pack, "manifest.json");
    expect(await problemAfter((pack) => rm(manifest(pack)))).toEqual(
      expectProblem("manifest_missing", null),
    );
    expect(await problemAfter((pack) => Bun.write(manifest(pack), "not json"))).toEqual(
      expectProblem("manifest_malformed", null),
    );
    const forged = await problemAfter(async (pack) => {
      const parsed = JSON.parse(await Bun.file(manifest(pack)).text());
      parsed.evidence[0].sha256 = "f".repeat(64);
      await Bun.write(manifest(pack), JSON.stringify(parsed));
    });
    expect(forged).toEqual(expectProblem("signature_invalid", null));
  });

  test("a file changed and its manifest line changed to match does not pass", async () => {
    const name = "exports/controls-matrix.xlsx";
    const problem = await problemAfter(async (pack) => {
      await Bun.write(join(pack, name), "forged");
      const parsed = JSON.parse(await Bun.file(join(pack, "manifest.json")).text());
      const line = parsed.files.find((file: { path: string }) => file.path === name);
      line.sha256 = sha256Of(new TextEncoder().encode("forged")).toHex();
      line.sizeBytes = 6;
      await Bun.write(join(pack, "manifest.json"), JSON.stringify(parsed));
    });
    expect(problem).toEqual(expectProblem("signature_invalid", null));
  });

  test("a folder that is not there is not found", async () => {
    const result = await verifySealedPack(join(scratch, "missing"));
    expect(result.ok ? null : result.error.code).toBe("USER_NOT_FOUND");
  });
});
