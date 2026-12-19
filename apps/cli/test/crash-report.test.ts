import { describe, expect, test } from "bun:test";
import { CrashReport, fixedClock, MAX_CRASH_FRAMES } from "@aa/core";
import fc from "fast-check";
import { buildCrashReport, type CrashContext, stackFrames } from "#src/support/crash-report.ts";

const CANARY = "CANARY-9c41-CLIENT";
const AT = "2026-12-16T01:02:03Z";
const context = (args: string[] = ["init", "--data-dir", `/data/${CANARY}`]): CrashContext => ({
  host: { version: "0.1.0", platform: "linux", arch: "x64", bunVersion: "1.4.4" },
  args,
  clock: fixedClock(AT),
});

/** An error with the canary in every place an error can carry text. */
function plantedError(secret: string): Error {
  const error = new TypeError(`ENOENT: open '/evidence/${secret}/Firewall Rules.xlsx'`, {
    cause: new Error(secret),
  });
  return Object.assign(error, {
    code: "ENOENT",
    path: `/evidence/${secret}.pdf`,
    syscall: secret,
    errors: [secret],
    detail: { text: secret },
  });
}

const json = (error: unknown, ctx = context()): string =>
  JSON.stringify(buildCrashReport(error, ctx));

describe("buildCrashReport", () => {
  test("keeps the host, the command, the error's name and code, and nothing else", () => {
    const report = buildCrashReport(plantedError(CANARY), context());
    expect(CrashReport.parse(report)).toEqual(report);
    expect(report).toMatchObject({
      format: 2,
      at: "2026-12-16",
      version: "0.1.0",
      platform: "linux",
      arch: "x64",
      bun: "1.4.4",
      command: "init",
      error: { name: "TypeError", code: "ENOENT" },
    });
    expect(json(plantedError(CANARY))).not.toContain(CANARY);
  });

  test("never carries client text, whatever is thrown and wherever it hides (property)", () => {
    const thrown = fc.oneof(
      fc.string().map((s) => plantedError(`${CANARY}${s}`)),
      fc
        .string()
        .map((s) => new Error(`${s}${CANARY}\n    at x (packages/core/src/${CANARY}.ts:1:1)`)),
      fc.string().map((s) => `${CANARY}${s}`),
      fc.string().map((s) => ({ code: "INTERNAL_IO", message: `${CANARY}${s}`, cause: CANARY })),
      fc.string().map((s) => Object.assign(new Error("x"), { name: `${CANARY}${s}` })),
      fc.string().map((s) => Object.assign(new Error("x"), { code: `${CANARY}${s}` })),
      fc.anything().map((value) => ({ value, note: CANARY })),
    );
    const args = fc.array(fc.string(), { maxLength: 4 }).map((rest) => [`${CANARY}`, ...rest]);
    fc.assert(
      fc.property(thrown, args, (error, argv) => {
        const text = json(error, context(argv));
        expect(text).not.toContain(CANARY);
        expect(CrashReport.safeParse(JSON.parse(text)).success).toBe(true);
      }),
    );
  });

  test("an argument that is not one of aa's commands is not kept", () => {
    expect(buildCrashReport(new Error("x"), context([CANARY])).command).toBeUndefined();
    expect(buildCrashReport(new Error("x"), context([])).command).toBeUndefined();
  });

  test("unknown host facts are left out, not guessed", () => {
    const ctx = {
      ...context(),
      host: { version: CANARY, platform: "freebsd", arch: "riscv64", bunVersion: CANARY },
    };
    const report = buildCrashReport(new Error("x"), ctx);
    expect(report.version ?? report.platform ?? report.arch ?? report.bun).toBeUndefined();
  });

  test("a hostile error whose getters throw still gives a report", () => {
    const hostile = new Proxy(new Error("x"), {
      get() {
        throw new Error(CANARY);
      },
    });
    const report = buildCrashReport(hostile, context());
    expect(report.error).toEqual({ name: "[redacted]" });
    expect(report.frames).toEqual([]);
  });
});

/** An error with a stack as the release binary prints it (source-mapped, repo-relative). */
function withStack(message: string, frames: string[]): Error {
  const error = new TypeError(message);
  error.stack = [`TypeError: ${message}`, ...frames].join("\n");
  return error;
}

describe("stackFrames", () => {
  test("keeps file, line and column of source-mapped frames; drops function names", () => {
    const error = withStack("boom", [
      "    at openEngagement (apps/cli/src/engagement/session.ts:120:15)",
      "    at node_modules/commander/lib/command.js:1200:7",
      "    at processTicksAndRejections (native:7:39)",
      "    at <anonymous> (/home/assessor/Client Co/run.ts:1:1)",
    ]);
    expect(stackFrames(error)).toEqual([
      { file: "apps/cli/src/engagement/session.ts", line: 120, column: 15 },
      { file: "node_modules/commander/lib/command.js", line: 1200, column: 7 },
    ]);
  });

  test("a frame-shaped line inside the message is never taken as a frame", () => {
    const message = `bad\n    at x (packages/core/src/${CANARY}.ts:1:1)`;
    const error = withStack(message, ["    at y (packages/core/src/ids.ts:2:3)"]);
    expect(stackFrames(error)).toEqual([{ file: "packages/core/src/ids.ts", line: 2, column: 3 }]);
  });

  test("a nested error's frame-shaped message line without a source extension is dropped (#119)", () => {
    const error = withStack("boom", [
      "    at y (packages/core/src/ids.ts:2:3)",
      "Caused by: Error: wrapped",
      "    at node_modules/x/AcmeCorp-report:1:1",
    ]);
    expect(stackFrames(error)).toEqual([{ file: "packages/core/src/ids.ts", line: 2, column: 3 }]);
  });

  test("a stack that does not start with the error's own header keeps no frame", () => {
    const error = new TypeError("boom");
    error.stack = `Other: ${CANARY}\n    at y (packages/core/src/${CANARY}.ts:2:3)`;
    expect(stackFrames(error)).toEqual([]);
  });

  test("keeps at most MAX_CRASH_FRAMES frames", () => {
    const lines = Array.from(
      { length: 40 },
      (_, i) => `    at f (packages/core/src/ids.ts:${i + 1}:1)`,
    );
    expect(stackFrames(withStack("boom", lines))).toHaveLength(MAX_CRASH_FRAMES);
  });

  test("a stack from a run from source (absolute paths) keeps no frame", () => {
    expect(stackFrames(new Error("x"))).toEqual([]);
  });
});
