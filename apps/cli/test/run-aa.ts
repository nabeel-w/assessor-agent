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

/** Runs `argv` in a child process with exactly `env`, and collects what it printed. */
export async function runCommand(
  argv: string[],
  env: Record<string, string | undefined>,
): Promise<AaRun> {
  const child = Bun.spawn(argv, { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout, stderr };
}

/** Runs `aa` end to end in a child process, exactly as a user would, with the bundled assets. */
export const runAa = (args: string[], env: Record<string, string> = {}): Promise<AaRun> =>
  runCommand([process.execPath, MAIN, ...args], { ...process.env, ...env });

/**
 * Runs the `aa` command tree in this process with injected dependencies, from argument parsing
 * to printed output and exit code, with fixtures or fakes in place of the real adapters.
 */
export async function runProgram(deps: Partial<ProgramDeps>, args: string[]): Promise<AaRun> {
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
    // Bun keeps the last exit code when it is set to undefined, so an unset one is put back as 0.
    process.exitCode = saved ?? 0;
  }
}
