import { expect, test } from "bun:test";
import { join } from "node:path";

const CANARY = "CANARY-3b7e-CHILD-STDERR";
const PARENT = join(import.meta.dir, "stderr-parent.ts");

/**
 * The parse child keeps Bun's default uncaught-error output: its message and stack go to its
 * stderr. The parent never forwards or logs that stream (#119, P6-T4 redaction review), so a
 * file name or evidence text in a parser's error cannot reach the assessor's terminal.
 */
test("the sandbox parent never forwards the parse child's stderr", async () => {
  const proc = Bun.spawn([process.execPath, PARENT, CANARY], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  expect(await proc.exited).toBe(0);
  expect(stdout).toStartWith("failed ");
  expect(stdout).not.toContain(CANARY);
  expect(stderr).not.toContain(CANARY);
});
