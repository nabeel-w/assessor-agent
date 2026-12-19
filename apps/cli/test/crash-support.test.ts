import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type CrashReport, fixedClock, MAX_SHOWN_CRASHES, SupportReport } from "@aa/core";
import { crashDataRoot, reportCrash } from "#src/support/crash-handler.ts";
import { buildCrashReport } from "#src/support/crash-report.ts";
import { crashReportsDir, readCrashReports, saveCrashReport } from "#src/support/crash-store.ts";
import { filesWithCanary } from "./canary-scan.ts";
import { runAa, runCommand } from "./run-aa.ts";

const CANARY = "CANARY-5e2d-CLIENT";
const PROBE = resolve(import.meta.dir, "crash-probe.ts");
const roots: string[] = [];
const tempRoot = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "aa-crash-"));
  roots.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const reportAt = (at: string): CrashReport =>
  buildCrashReport(new TypeError(CANARY), {
    host: { version: "0.1.0", platform: "linux", arch: "x64", bunVersion: "1.4.4" },
    args: ["doctor"],
    clock: fixedClock(at),
  });

/** Writes a file into the crash-reports folder as someone editing it by hand would. */
function plant(dataRoot: string, name: string, content: unknown): void {
  mkdirSync(crashReportsDir(dataRoot), { recursive: true });
  writeFileSync(join(crashReportsDir(dataRoot), name), JSON.stringify(content));
}

describe("crash report store", () => {
  test("saves a private file and reads it back", () => {
    const root = tempRoot();
    const path = saveCrashReport(root, reportAt("2026-12-16T01:00:00Z"));
    expect(path).toBeDefined();
    if (process.platform !== "win32") {
      expect(statSync(path as string).mode & 0o777).toBe(0o600);
      expect(statSync(crashReportsDir(root)).mode & 0o777).toBe(0o700);
    }
    const read = readCrashReports(root);
    expect(read).toEqual({ total: 1, unreadable: 0, shown: [reportAt("2026-12-16T01:00:00Z")] });
  });

  test("an edited or foreign file is counted as unreadable and never shown", () => {
    const root = tempRoot();
    const valid = reportAt("2026-12-16T01:00:00Z");
    plant(root, "message.json", { ...valid, error: { ...valid.error, message: CANARY } });
    plant(root, "extra.json", { ...valid, note: CANARY });
    plant(root, "path.json", {
      ...valid,
      frames: [{ file: `/home/${CANARY}`, line: 1, column: 1 }],
    });
    plant(root, "text.json", CANARY);
    writeFileSync(join(crashReportsDir(root), "broken.json"), `{"format":1,"${CANARY}`);
    writeFileSync(join(crashReportsDir(root), "notes.txt"), CANARY);
    const read = readCrashReports(root);
    expect(read).toEqual({ total: 5, unreadable: 5, shown: [] });
    expect(JSON.stringify(read)).not.toContain(CANARY);
  });

  test("shows the newest reports first, at most MAX_SHOWN_CRASHES", () => {
    const root = tempRoot();
    const times = ["01", "05", "03", "02", "06", "04", "00"].map((m) => `2026-12-16T01:${m}:00Z`);
    for (const at of times) saveCrashReport(root, reportAt(at));
    const read = readCrashReports(root);
    expect(read.total).toBe(times.length);
    expect(read.shown.map((r) => r.at)).toEqual(
      ["06", "05", "04", "03", "02"]
        .map((m) => `2026-12-16T01:${m}:00Z`)
        .slice(0, MAX_SHOWN_CRASHES),
    );
  });

  test("no folder means no reports", () => {
    expect(readCrashReports(join(tempRoot(), "missing"))).toEqual({
      total: 0,
      unreadable: 0,
      shown: [],
    });
  });
});

describe("crash handler", () => {
  test("crashDataRoot follows --data-dir in either form, else the environment", () => {
    expect(crashDataRoot(["init", "--data-dir", "/d1"], {})).toBe("/d1");
    expect(crashDataRoot(["init", "--data-dir=/d2"], {})).toBe("/d2");
    expect(crashDataRoot(["init"], { AA_DATA_DIR: "/d3" })).toBe("/d3");
  });

  test("reportCrash saves the report and tells the user where, with no client text", () => {
    const root = tempRoot();
    const out: string[] = [];
    reportCrash(new Error(CANARY), {
      context: {
        host: { version: "0.1.0", platform: "linux", arch: "x64", bunVersion: "1.4.4" },
        args: ["init"],
        clock: fixedClock("2026-12-16T01:00:00Z"),
      },
      dataRoot: root,
      writeStderr: (text) => out.push(text),
    });
    const text = out.join("");
    expect(text).toContain("aa: internal error (Error)");
    expect(text).toContain(crashReportsDir(root));
    expect(text).toContain("nothing was sent");
    expect(text).not.toContain(CANARY);
    expect(readCrashReports(root).total).toBe(1);
  });

  test("with nowhere to save, only the redacted line is printed", () => {
    const out: string[] = [];
    reportCrash(new Error(CANARY), {
      context: {
        host: { version: "0.1.0", platform: "linux", arch: "x64", bunVersion: "1.4.4" },
        args: [],
        clock: fixedClock("2026-12-16T01:00:00Z"),
      },
      dataRoot: undefined,
      writeStderr: (text) => out.push(text),
    });
    expect(out.join("")).toBe("aa: internal error (Error)\n");
  });

  test.each(["throw", "reject"])(
    "an uncaught %s exits 3, prints no client text and leaves none on disk",
    async (mode) => {
      const root = tempRoot();
      const since = Date.now() - 1000;
      const run = await runCommand([process.execPath, PROBE, "init", "--data-dir", root], {
        ...process.env,
        PROBE_CANARY: CANARY,
        PROBE_MODE: mode,
      });
      expect(run.code).toBe(3);
      expect(run.stdout + run.stderr).not.toContain(CANARY);
      expect(run.stderr).toContain("a crash report with no client data was saved");
      const files = readdirSync(crashReportsDir(root));
      expect(files).toHaveLength(1);
      expect(await filesWithCanary([root], since, CANARY)).toEqual([]);
      const [report] = readCrashReports(root).shown;
      expect(report).toMatchObject({ command: "init", error: { name: "Error" } });
      if (mode === "throw") expect(report?.error.code).toBe("ENOENT");
    },
  );
});

/**
 * Each end-to-end test starts `aa` up to three times, and `aa support` runs the doctor checks
 * (the sandbox's included); under a full parallel `bun run verify` that took over Bun's 5 s
 * default once (#144), so these get the 30 s the other end-to-end tests have.
 */
const E2E_MS = 30_000;

describe("aa support (end to end)", () => {
  test(
    "--json prints a valid report that leaves out unreadable crash files",
    async () => {
      const root = tempRoot();
      saveCrashReport(root, reportAt("2026-12-16T01:00:00Z"));
      plant(root, "edited.json", { ...reportAt("2026-12-16T02:00:00Z"), message: CANARY });
      const run = await runAa(["support", "--json", "--data-dir", root]);
      expect(run.code).toBe(0);
      const report = SupportReport.parse(JSON.parse(run.stdout));
      expect(report.crashes).toMatchObject({ total: 2, unreadable: 1 });
      expect(report.crashes.shown).toHaveLength(1);
      expect(report.checks.map((c) => c.name)).toContain("sandbox");
      expect(run.stdout + run.stderr).not.toContain(CANARY);
      expect(run.stdout).not.toContain(root);
    },
    E2E_MS,
  );

  test(
    "prints Markdown for an issue, and --out saves it once without overwriting",
    async () => {
      const root = tempRoot();
      saveCrashReport(root, reportAt("2026-12-16T01:00:00Z"));
      const printed = await runAa(["support", "--data-dir", root]);
      expect(printed.code).toBe(0);
      expect(printed.stdout).toContain("## Environment (from `aa support`)");
      expect(printed.stdout).toContain("`aa doctor` crashed with TypeError");
      const out = join(root, "issue.md");
      const saved = await runAa(["support", "--data-dir", root, "--out", out]);
      expect(saved.code).toBe(0);
      expect(saved.stderr).toContain("nothing was sent");
      expect(await Bun.file(out).text()).toContain("## Crash reports");
      const again = await runAa(["support", "--data-dir", root, "--out", out]);
      expect(again.code).toBe(1);
      expect(again.stderr).toContain("USER_CONFLICT");
    },
    E2E_MS,
  );
});
