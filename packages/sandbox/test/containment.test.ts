import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MiB } from "@aa/core";
import { SANDBOX_ERRORS } from "#src/errors.ts";
import type { RssProbe } from "#src/rss.ts";
import { parseInSandbox } from "#src/runner.ts";
import { hostileCommand, runHostile, SAMPLE } from "./run-hostile.ts";

/**
 * A grandchild of the worker must not hold the parent past the time limit, and it must die with
 * the worker: with its process group on Linux and macOS, with its Job Object on Windows (#85).
 * Each grandchild writes a rising count to its own file while it runs; the count stopping is how
 * the test sees it gone (a zombie would still answer kill 0).
 */
const dir = mkdtempSync(join(tmpdir(), "aa-sandbox-test-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const readBeat = (path: string): string | undefined => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
};

async function expectStopped(path: string): Promise<void> {
  await Bun.sleep(300);
  const before = readBeat(path);
  await Bun.sleep(300);
  expect(readBeat(path)).toBe(before);
}

describe("parseInSandbox: a worker's children", () => {
  test("a grandchild holding stdout for 20 s does not hold the parent past the timeout", async () => {
    const beat = join(dir, "hold");
    const started = performance.now();
    const result = await runHostile("grandchild", { timeoutMs: 500 }, undefined, ["hold", beat]);
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(result).toEqual({ ok: false, error: SANDBOX_ERRORS.timeout });
    await expectStopped(beat);
  }, 10_000);

  test("a grandchild holding memory is killed with the worker's process group or job", async () => {
      const beat = join(dir, "alloc");
      const result = await runHostile("grandchild", { timeoutMs: 3_000 }, undefined, [
        "alloc",
        beat,
      ]);
    expect(result).toEqual({ ok: false, error: SANDBOX_ERRORS.timeout });
    // It ran (the count was written) and has stopped since.
    expect(readBeat(beat)).toBeDefined();
    await expectStopped(beat);
  }, 10_000);
});

/**
 * The OS memory limit holds with the watchdog blind (#85): the probe always reads a small figure,
 * and the worker allocates until the OS refuses, so it fails long before the time limit. macOS
 * accepts `RLIMIT_DATA` but does not apply it to `mmap`; there the watchdog is the limit.
 */
describe("parseInSandbox: the OS memory limit", () => {
  const blind: RssProbe = async () => 1;

  test.skipIf(process.platform === "darwin")(
    "stops a worker that allocates past it, without the watchdog",
    async () => {
      const started = performance.now();
      const result = await parseInSandbox(
        { mediaType: "text/plain", bytes: SAMPLE },
        {
          command: hostileCommand("alloc-forever"),
          limits: { timeoutMs: 30_000, osMemoryLimitBytes: 1024 * MiB },
          rssProbe: blind,
          rssSampleMs: 20,
        },
      );
      expect(result.ok).toBe(false);
      expect(result.ok ? undefined : result.error).not.toBe(SANDBOX_ERRORS.timeout);
      expect(performance.now() - started).toBeLessThan(20_000);
    },
    40_000,
  );
});
