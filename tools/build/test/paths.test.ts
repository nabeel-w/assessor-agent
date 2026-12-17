import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DIST } from "#src/command.ts";
import { staysInRealDist } from "#src/paths.ts";
import { buildInProcess, REPO_ROOT } from "#src/run.ts";

/** A folder under dist/ for this file's links, and a folder outside the repo they point at. */
const BASE = `${DIST}/test-links-${Bun.randomUUIDv7()}`;
let outside = "";

beforeAll(async () => {
  outside = await mkdtemp(join(tmpdir(), "aa-outside-"));
  await mkdir(join(REPO_ROOT, BASE, "real"), { recursive: true });
  await symlink(outside, join(REPO_ROOT, BASE, "link"), "junction");
  await mkdir(join(REPO_ROOT, BASE, "target-link"));
  await symlink(outside, join(REPO_ROOT, BASE, "target-link", "host"), "junction");
});

afterAll(async () => {
  await rm(join(REPO_ROOT, BASE), { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

describe("staysInRealDist (PR #105 review note 1)", () => {
  test("accepts dist/ and folders under it, made or not", () => {
    expect(staysInRealDist(REPO_ROOT, DIST)).toBe(true);
    expect(staysInRealDist(REPO_ROOT, `${BASE}/real`)).toBe(true);
    expect(staysInRealDist(REPO_ROOT, `${BASE}/real/not-made/yet`)).toBe(true);
  });

  test("refuses a folder that a symbolic link under dist/ sends elsewhere", () => {
    expect(staysInRealDist(REPO_ROOT, `${BASE}/link`)).toBe(false);
    expect(staysInRealDist(REPO_ROOT, `${BASE}/link/not-made`)).toBe(false);
    expect(staysInRealDist(REPO_ROOT, `${BASE}/target-link/host`)).toBe(false);
  });

  test("the build refuses such a folder, for the out-dir or the target's folder, and writes nothing", async () => {
    expect(await buildInProcess("host", `${BASE}/link`)).toBe(false);
    expect(await buildInProcess("host", `${BASE}/target-link`)).toBe(false);
    expect(await readdir(outside)).toEqual([]);
  });
});
