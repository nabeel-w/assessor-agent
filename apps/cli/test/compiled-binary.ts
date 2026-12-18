import { afterAll, beforeAll } from "bun:test";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");

/**
 * This module instance's own build folder under dist/. `bun test --parallel` runs each test file
 * in its own global, so every file that needs the binary builds its own copy: no file runs a
 * binary another file is rewriting.
 */
const OUT_DIR = `dist/test-host-${Bun.randomUUIDv7()}`;

/** The host binary that build.ts writes into this module's build folder. */
export const BINARY = resolve(
  REPO_ROOT,
  OUT_DIR,
  "host",
  process.platform === "win32" ? "aa.exe" : "aa",
);

const BUILD_TIMEOUT = 120_000;

let built: Promise<void> | undefined;

/** Builds the binary once for this module instance, with the repo's own build tool and flags. */
function buildBinary(): Promise<void> {
  built ??= (async () => {
    const child = Bun.spawn(
      [process.execPath, "tools/build/src/build.ts", "--out-dir", OUT_DIR, "--host"],
      {
        cwd: REPO_ROOT,
        env: { PATH: process.env.PATH ?? "" },
        stdin: "ignore",
        stdout: "ignore",
        stderr: "inherit",
      },
    );
    if ((await child.exited) !== 0) throw new Error(`host build into ${OUT_DIR} failed`);
  })();
  return built;
}

/** Removes the build folder, so the next file that needs the binary builds it again. */
async function removeBinary(): Promise<void> {
  built = undefined;
  await rm(resolve(REPO_ROOT, OUT_DIR), { recursive: true, force: true });
}

/** Builds the binary before the calling file's tests and removes it after them. */
export function withCompiledBinary(): void {
  beforeAll(buildBinary, BUILD_TIMEOUT);
  afterAll(removeBinary);
}
