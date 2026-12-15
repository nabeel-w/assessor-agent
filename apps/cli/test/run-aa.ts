import { spyOn } from "bun:test";
import { resolve } from "node:path";
import { buildProgram, type ProgramDeps } from "#src/program.ts";

/** What one `aa` run printed and how it exited. */
export interface AaRun {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

const MAIN = resolve(import.meta.dir, "..", "src", "main.ts");

/** Runs `aa` end to end in a child process, exactly as a user would, with the bundled assets. */
export async function runAa(args: string[], env: Record<string, string> = {}): Promise<AaRun> {
  const child = Bun.spawn([process.execPath, MAIN, ...args], {
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout, stderr };
}

/**
 * Runs the `aa` command tree in this process with injected dependencies, from argument parsing
 * to printed output and exit code, for paths the bundled assets cannot reach yet.
 */
export async function runProgram(deps: ProgramDeps, args: string[]): Promise<AaRun> {
  const out: string[] = [];
  const errs: string[] = [];
  const capture = (sink: string[]) => (chunk: unknown) => sink.push(String(chunk)) > 0;
  const stdout = spyOn(process.stdout, "write").mockImplementation(capture(out));
  const stderr = spyOn(process.stderr, "write").mockImplementation(capture(errs));
  const saved = process.exitCode;
  process.exitCode = 0;
  try {
    await buildProgram(deps).parseAsync(args, { from: "user" });
    return { code: Number(process.exitCode ?? 0), stdout: out.join(""), stderr: errs.join("") };
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
    process.exitCode = saved;
  }
}
