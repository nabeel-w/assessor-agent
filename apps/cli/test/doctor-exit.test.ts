import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DoctorCheck } from "#src/doctor/report.ts";
import type { ProgramDeps } from "#src/program.ts";
import { runProgram } from "./run-aa.ts";

const DATA_ROOT = join(tmpdir(), `aa-doctor-exit-${Bun.randomUUIDv7()}`);
const DETAIL = "planted sandbox failure";

const sandboxCheck =
  (status: DoctorCheck["status"]): ProgramDeps["sandboxCheck"] =>
  async () => ({ name: "sandbox", status, detail: DETAIL });

const doctor = (status: DoctorCheck["status"], json: boolean) =>
  runProgram({ sandboxCheck: sandboxCheck(status) }, [
    "doctor",
    "--offline",
    "--data-dir",
    DATA_ROOT,
    ...(json ? ["--json"] : []),
  ]);

describe("aa doctor exit code", () => {
  test("exits 3 with --json when the sandbox check fails, and reports the failure", async () => {
    const { code, stdout } = await doctor("failed", true);
    expect(code).toBe(3);
    const report = JSON.parse(stdout) as { checks: DoctorCheck[] };
    expect(report.checks).toContainEqual({ name: "sandbox", status: "failed", detail: DETAIL });
  }, 60_000);

  test("exits 3 without --json when the sandbox check fails, and prints the failure", async () => {
    const { code, stdout } = await doctor("failed", false);
    expect(code).toBe(3);
    expect(stdout).toContain(DETAIL);
  }, 60_000);

  test("exits 0 when the same run's sandbox check passes", async () => {
    const { code } = await doctor("ok", true);
    expect(code).toBe(0);
  }, 60_000);
});
