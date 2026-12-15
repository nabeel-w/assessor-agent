import { resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");

/** The host binary that `bun run build:host` writes. */
export const BINARY = resolve(
  REPO_ROOT,
  "dist",
  "host",
  process.platform === "win32" ? "aa.exe" : "aa",
);

let built: Promise<void> | undefined;

/**
 * Builds the compiled binary once per test run, with the repo's own build:host script so the
 * flags stay in one place; every test file that needs it awaits the same build.
 */
export function buildBinary(): Promise<void> {
  built ??= (async () => {
    const child = Bun.spawn([process.execPath, "run", "build:host"], {
      cwd: REPO_ROOT,
      env: { PATH: process.env.PATH ?? "" },
      stdin: "ignore",
      stdout: "ignore",
      stderr: "inherit",
    });
    if ((await child.exited) !== 0) throw new Error("bun run build:host failed");
  })();
  return built;
}
