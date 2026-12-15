import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SANDBOX_ERRORS } from "#src/errors.ts";
import { usesProcessGroup } from "#src/process-group.ts";
import { runHostile } from "./run-hostile.ts";

/**
 * A grandchild of the worker must not hold the parent past the time limit, and on Linux and
 * macOS it must die with the worker. Each grandchild writes a rising count to its own file while
 * it runs; the count stopping is how the test sees it gone (a zombie would still answer kill 0).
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
    if (usesProcessGroup()) await expectStopped(beat);
  }, 10_000);

  test.if(usesProcessGroup())(
    "a grandchild holding memory is killed with the worker's process group",
    async () => {
      const beat = join(dir, "alloc");
      const result = await runHostile("grandchild", { timeoutMs: 3_000 }, undefined, [
        "alloc",
        beat,
      ]);
      expect(result).toEqual({ ok: false, error: SANDBOX_ERRORS.timeout });
      // It ran (the count was written) and has stopped since.
      expect(readBeat(beat)).toBeDefined();
      await expectStopped(beat);
    },
    10_000,
  );
});
