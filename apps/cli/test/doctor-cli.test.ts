import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

const MAIN = resolve(import.meta.dir, "..", "src", "main.ts");

async function runAa(args: string[]): Promise<{ code: number; stdout: string }> {
  const child = Bun.spawn([process.execPath, MAIN, ...args], {
    env: { ...process.env, AA_DATA_DIR: "/tmp/aa-doctor-test", NO_COLOR: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return { code, stdout };
}

describe("aa doctor (end to end)", () => {
  test("--offline --json prints the report and exits 0", async () => {
    const { code, stdout } = await runAa(["doctor", "--offline", "--json"]);
    expect(code).toBe(0);
    const report = JSON.parse(stdout);
    expect(report.offline).toBe(true);
    expect(report.dataRoot).toEqual({ path: "/tmp/aa-doctor-test", source: "AA_DATA_DIR" });
    expect(report.platform.os).toBe(process.platform);
  });

  test("--offline piped output is plain text", async () => {
    const { code, stdout } = await runAa(["doctor", "--offline"]);
    expect(code).toBe(0);
    expect(stdout).toContain("aa doctor");
    expect(stdout).not.toContain("\u001b[");
  });
});
