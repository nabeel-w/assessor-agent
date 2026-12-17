import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { isWiderThanPrivate, probeSqlite, widePaths } from "#src/index.ts";

const POSIX = process.platform !== "win32";
const made: string[] = [];
const dataRoot = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "aa-host-check-"));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("probeSqlite", () => {
  test("this SQLite takes every setting, enforces STRICT and reports its version", () => {
    const probed = probeSqlite();
    expect(probed.ok).toBe(true);
    if (!probed.ok) return;
    expect(probed.value.version).toMatch(/^3\.\d+\.\d+$/);
    expect(typeof probed.value.fts5).toBe("boolean");
  });
});

describe("isWiderThanPrivate", () => {
  test("any group or other bit is wider; owner bits alone are not", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0o7777 }), (mode) => {
        expect(isWiderThanPrivate(mode)).toBe((mode & 0o077) !== 0);
      }),
    );
    expect(isWiderThanPrivate(0o700)).toBe(false);
    expect(isWiderThanPrivate(0o600)).toBe(false);
    expect(isWiderThanPrivate(0o640)).toBe(true);
    expect(isWiderThanPrivate(0o755)).toBe(true);
  });
});

describe.if(POSIX)("widePaths", () => {
  test("a missing data root is null", async () => {
    expect(await widePaths(join(dataRoot(), "absent"))).toEqual({ ok: true, value: null });
  });

  test("a private tree has nothing to report", async () => {
    const root = dataRoot();
    chmodSync(root, 0o700);
    mkdirSync(join(root, "engagements", "e"), { recursive: true, mode: 0o700 });
    writeFileSync(join(root, "engagements", "e", "db.sqlite"), "", { mode: 0o600 });
    expect(await widePaths(root)).toEqual({ ok: true, value: [] });
  });

  test("names every folder and file others can open, and skips links", async () => {
    const root = dataRoot();
    chmodSync(root, 0o755);
    mkdirSync(join(root, "engagements"), { mode: 0o700 });
    writeFileSync(join(root, "engagements", "open.toml"), "", { mode: 0o644 });
    symlinkSync("/etc/hosts", join(root, "link"));
    expect(await widePaths(root)).toEqual({
      ok: true,
      value: [".", join("engagements", "open.toml")],
    });
  });
});
