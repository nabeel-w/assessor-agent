import { expect, test } from "bun:test";
import { join } from "node:path";

const PROBE = join(import.meta.dir, "support", "stray-probe.ts");

test("a stray rejection fails the scope it is reported in, and only that scope", async () => {
  const child = Bun.spawn([process.execPath, PROBE], { stdout: "pipe", stderr: "pipe" });
  const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  expect(code).toBe(0);
  expect(JSON.parse(out)).toEqual({
    listenersBefore: 0,
    clean: "ok",
    // Reported only after the work settled, in the same tick: the macrotask wait still sees it.
    sameTick: "INTERNAL_PARSE_FAILED",
    midWork: "INTERNAL_PARSE_FAILED",
    throws: "INTERNAL_PARSE_FAILED",
    siblingAfterStray: "ok",
    // With no scope open and no watch, nothing listens: other processes keep Bun's default.
    listenersAfterScopes: 0,
    // A rejection on a later timer is charged to whatever runs when it is reported.
    laterTimer: "ok",
    seenBeforeTimer: false,
    seenAfterTimer: true,
    seenOutside: true,
  });
});
