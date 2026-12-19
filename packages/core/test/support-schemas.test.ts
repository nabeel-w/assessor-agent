import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { reduceError } from "#src/log-fields.ts";
import {
  CrashFrame,
  CrashReport,
  MAX_CRASH_FRAMES,
  MAX_SHOWN_CRASHES,
  SupportReport,
} from "#src/schemas/support.ts";

const frame = (file: string) => ({ file, line: 12, column: 3 });
const REPORT = {
  format: 2,
  at: "2026-12-16",
  version: "0.1.0",
  platform: "linux",
  arch: "x64",
  bun: "1.4.4",
  command: "init",
  error: { name: "TypeError", code: "ENOENT" },
  frames: [frame("packages/core/src/ids.ts")],
};

describe("CrashFrame", () => {
  test("keeps source-mapped paths of our code and of bundled libraries", () => {
    for (const file of [
      "packages/core/src/ids.ts",
      "apps/cli/src/commands/init.ts",
      "tools/build/src/build.ts",
      "node_modules/ink/build/reconciler.js",
      "node_modules/@clack/prompts/dist/index.mjs",
    ]) {
      expect(CrashFrame.safeParse(frame(file)).success).toBe(true);
    }
  });

  test("refuses absolute, climbing, spaced and unknown paths", () => {
    for (const file of [
      "/home/assessor/engagements/Client Co/evidence.pdf",
      "C:\\Users\\assessor\\evidence.pdf",
      "/$bunfs/root/aa",
      "packages/core/src/../../../../etc/passwd",
      "packages/core/src/.hidden",
      "node_modules/../x/y.js",
      "packages/core/src/Firewall Rules.xlsx",
      "evidence/q3_payroll.xlsx",
      "packages/core/src",
      "packages/core/src/x.ts:1:2",
      "node_modules/x/AcmeCorp-report",
      "packages/core/src/notes",
      "packages/core/src/evidence.xlsx",
    ]) {
      expect(CrashFrame.safeParse(frame(file)).success).toBe(false);
    }
  });

  test("any string with a space, a colon or a leading slash is refused (property)", () => {
    fc.assert(
      fc.property(fc.string(), fc.constantFrom(" ", ":", "\\", "\n"), (text, bad) => {
        const file = `packages/core/src/${text}${bad}${text}.ts`;
        expect(CrashFrame.safeParse(frame(file)).success).toBe(false);
        expect(CrashFrame.safeParse(frame(`/${text}`)).success).toBe(false);
      }),
    );
  });
});

describe("CrashReport", () => {
  test("accepts a well-formed report", () => {
    expect(CrashReport.parse(REPORT)).toEqual(REPORT as CrashReport);
  });

  test("is strict: no message, stack, path or any other extra field", () => {
    for (const extra of ["message", "stack", "path", "cause", "argv", "note"]) {
      expect(CrashReport.safeParse({ ...REPORT, [extra]: "x" }).success).toBe(false);
      expect(
        CrashReport.safeParse({ ...REPORT, error: { ...REPORT.error, [extra]: "x" } }).success,
      ).toBe(false);
    }
  });

  test("every string field is a closed set or a narrow format", () => {
    const planted = "Client Co budget.xlsx";
    for (const field of ["version", "platform", "arch", "bun", "command", "at"]) {
      expect(CrashReport.safeParse({ ...REPORT, [field]: planted }).success).toBe(false);
    }
    expect(CrashReport.safeParse({ ...REPORT, error: { name: planted } }).success).toBe(false);
    expect(
      CrashReport.safeParse({ ...REPORT, error: { name: "Error", code: planted } }).success,
    ).toBe(false);
  });

  test("keeps at most MAX_CRASH_FRAMES frames", () => {
    const frames = Array.from({ length: MAX_CRASH_FRAMES + 1 }, () => REPORT.frames[0]);
    expect(CrashReport.safeParse({ ...REPORT, frames }).success).toBe(false);
  });
});

describe("SupportReport", () => {
  const SUPPORT = {
    version: "0.1.0",
    platform: "darwin",
    arch: "arm64",
    libc: "not_applicable",
    bun: "1.4.4",
    checks: [{ name: "sandbox", status: "ok" }],
    crashes: { total: 1, unreadable: 0, shown: [REPORT] },
  };

  test("accepts a well-formed report and refuses a check's detail text", () => {
    expect(SupportReport.parse(SUPPORT)).toEqual(SUPPORT as SupportReport);
    const detailed = { ...SUPPORT, checks: [{ name: "sandbox", status: "ok", detail: "/home/x" }] };
    expect(SupportReport.safeParse(detailed).success).toBe(false);
    expect(SupportReport.safeParse({ ...SUPPORT, dataRoot: "/home/x" }).success).toBe(false);
  });

  test("shows at most MAX_SHOWN_CRASHES crash reports", () => {
    const shown = Array.from({ length: MAX_SHOWN_CRASHES + 1 }, () => REPORT);
    const crashes = { total: shown.length, unreadable: 0, shown };
    expect(SupportReport.safeParse({ ...SUPPORT, crashes }).success).toBe(false);
  });
});

describe("reduceError", () => {
  test("keeps only a known name and code", () => {
    const error = Object.assign(new TypeError("open '/evidence/Client Co.pdf'"), {
      code: "ENOENT",
      path: "/evidence/Client Co.pdf",
    });
    expect(reduceError(error)).toEqual({ name: "TypeError", code: "ENOENT" });
  });

  test("redacts an unknown name and anything thrown that is not an error", () => {
    class ClientCoError extends Error {
      override name = "ClientCoError";
    }
    expect(reduceError(new ClientCoError("x"))).toEqual({ name: "[redacted]" });
    expect(reduceError("Client Co budget.xlsx")).toEqual({ name: "[redacted]" });
    expect(reduceError({ message: "Client Co" })).toEqual({ name: "[redacted]" });
    expect(reduceError(undefined)).toEqual({ name: "[redacted]" });
  });
});
