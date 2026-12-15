import { describe, expect, test } from "bun:test";
import { classifyLibc } from "#src/doctor/libc.ts";
import { renderDoctorText } from "#src/doctor/render.ts";
import {
  computeDoctorReport,
  type DoctorCheck,
  type DoctorInput,
  hasFailedCheck,
} from "#src/doctor/report.ts";
import { checkSandbox } from "#src/doctor/sandbox-check.ts";
import { shouldUseColor } from "#src/terminal.ts";

const input: DoctorInput = {
  version: "1.2.3",
  offline: true,
  platform: "linux",
  arch: "arm64",
  libc: "musl",
  bunVersion: "1.4.4",
  env: {},
  homedir: "/home/alex",
  sandbox: { name: "sandbox", status: "ok", detail: "parse worker answered" },
};

describe("computeDoctorReport", () => {
  test("reports platform, Bun version and data root", () => {
    const report = computeDoctorReport(input);
    expect(report.version).toBe("1.2.3");
    expect(report.platform).toEqual({ os: "linux", arch: "arm64", libc: "musl" });
    expect(report.bun).toBe("1.4.4");
    expect(report.dataRoot.path).toBe("/home/alex/.local/share/assessor-agent");
  });

  test("marks keychain and SQLite as not yet checked", () => {
    const names = computeDoctorReport(input)
      .checks.filter((c) => c.status === "not_checked")
      .map((c) => c.name);
    expect(names).toEqual(["keychain", "sqlite"]);
  });

  test("includes the parse sandbox check and flags a failed check", () => {
    const report = computeDoctorReport(input);
    expect(report.checks.map((c) => c.name)).toEqual(["keychain", "sqlite", "sandbox", "endpoint"]);
    expect(hasFailedCheck(report)).toBe(false);
    const failed: DoctorCheck = { name: "sandbox", status: "failed", detail: "worker failed" };
    expect(hasFailedCheck(computeDoctorReport({ ...input, sandbox: failed }))).toBe(true);
  });

  test("skips the endpoint check offline and defers it online", () => {
    const endpoint = (offline: boolean) =>
      computeDoctorReport({ ...input, offline }).checks.find((c) => c.name === "endpoint");
    expect(endpoint(true)?.status).toBe("skipped");
    expect(endpoint(false)?.status).toBe("not_checked");
  });
});

describe("classifyLibc", () => {
  test("distinguishes musl, glibc and unknown on Linux only", () => {
    expect(
      classifyLibc({ platform: "linux", muslLoaderFound: true, glibcRuntime: undefined }),
    ).toBe("musl");
    expect(classifyLibc({ platform: "linux", muslLoaderFound: false, glibcRuntime: "2.39" })).toBe(
      "glibc",
    );
    expect(
      classifyLibc({ platform: "linux", muslLoaderFound: false, glibcRuntime: undefined }),
    ).toBe("unknown");
    expect(classifyLibc({ platform: "win32", muslLoaderFound: false, glibcRuntime: "2.39" })).toBe(
      "not_applicable",
    );
  });
});

describe("terminal output", () => {
  test("uses colour only on a TTY without NO_COLOR", () => {
    expect(shouldUseColor({}, true)).toBe(true);
    expect(shouldUseColor({}, false)).toBe(false);
    expect(shouldUseColor({ NO_COLOR: "1" }, true)).toBe(false);
    expect(shouldUseColor({ NO_COLOR: "" }, true)).toBe(true);
  });

  test("plain text has no escape codes and lists every check", () => {
    const text = renderDoctorText(computeDoctorReport(input), false);
    expect(text).not.toContain("\u001b[");
    expect(text).toContain("linux arm64 (musl)");
    expect(text).toContain("skipped (--offline)");
    expect(text).toContain("not yet checked (P6-T4)");
  });

  test("colour mode adds escape codes", () => {
    expect(renderDoctorText(computeDoctorReport(input), true)).toContain("\u001b[");
  });
});

describe("sandbox check", () => {
  test("fails when the memory watchdog cannot read memory, without starting the worker", async () => {
    const check = await checkSandbox({
      command: ["/nonexistent/aa", "__parse"],
      rssProbe: async () => undefined,
    });
    expect(check).toEqual({
      name: "sandbox",
      status: "failed",
      detail: "memory watchdog cannot read process memory",
    });
  });
});
