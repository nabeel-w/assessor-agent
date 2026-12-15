import { expect, test } from "bun:test";
import { join } from "node:path";

const PROBE = join(import.meta.dir, "support", "stray-probe.ts");

async function probe(mode: string): Promise<unknown> {
  const child = Bun.spawn([process.execPath, PROBE, mode], { stdout: "pipe", stderr: "pipe" });
  const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  expect(code).toBe(0);
  return JSON.parse(out);
}

test("a stray rejection fails the scope it is reported in, and only that scope", async () => {
  expect(await probe("scopes")).toEqual({
    listenersBefore: 0,
    clean: "ok",
    // Reported only after the work settled, in the same tick: the macrotask wait still sees it.
    sameTick: "INTERNAL_PARSE_FAILED",
    midWork: "INTERNAL_PARSE_FAILED",
    throws: "INTERNAL_PARSE_FAILED",
    // A synchronous throw is a failed result too, never a throw out of the guard.
    throwsSynchronously: "INTERNAL_PARSE_FAILED",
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

test("a rejection left by earlier work is never charged to the scope opened after it", async () => {
  expect(await probe("stray-before-scope")).toEqual({
    unscoped: "unscoped",
    scope: "ok",
    seenOutside: true,
  });
});
