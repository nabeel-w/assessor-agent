import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { isWiderThanPrivate, narrowWidePaths, probeSqlite, widePaths } from "#src/index.ts";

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

describe.if(POSIX)("narrowWidePaths (#161)", () => {
  test("narrows wide folders to 0700 and files to 0600, and leaves links alone", async () => {
    const root = dataRoot();
    chmodSync(root, 0o755);
    mkdirSync(join(root, "engagements"), { mode: 0o750 });
    const file = join(root, "engagements", "open.toml");
    writeFileSync(file, "", { mode: 0o644 });
    const outside = join(dataRoot(), "outside.txt");
    writeFileSync(outside, "", { mode: 0o644 });
    symlinkSync(outside, join(root, "link"));
    expect(await narrowWidePaths(root)).toEqual({ ok: true, value: { narrowed: 3, failed: 0 } });
    expect(statSync(root).mode & 0o777).toBe(0o700);
    expect(statSync(join(root, "engagements")).mode & 0o777).toBe(0o700);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(outside).mode & 0o777).toBe(0o644);
    expect(lstatSync(join(root, "link")).isSymbolicLink()).toBe(true);
    expect(await widePaths(root)).toEqual({ ok: true, value: [] });
  });

  test("a missing data root narrows nothing", async () => {
    expect(await narrowWidePaths(join(dataRoot(), "absent"))).toEqual({
      ok: true,
      value: { narrowed: 0, failed: 0 },
    });
  });
});
