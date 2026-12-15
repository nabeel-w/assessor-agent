import { dirname } from "node:path";
import { type AaError, err, ok, type ParseOutput, type Result } from "@aa/core";
import { SANDBOX_ERRORS, type SandboxFailure } from "#src/errors.ts";
import { DEFAULT_RSS_SAMPLE_MS, DEFAULT_SANDBOX_LIMITS, type SandboxLimits } from "#src/limits.ts";
import { decodeResponse, encodeRequest, type ParseJob } from "#src/protocol.ts";
import { readCapped } from "#src/read-capped.ts";
import { platformRssProbe, type RssProbe } from "#src/rss.ts";
import { watchRss } from "#src/watchdog.ts";

/** The only environment the child gets (Parser isolation): nothing of the parent's leaks in. */
const WORKER_ENV = Object.freeze({ AA_PARSE: "1" });

/** True in the child started by the sandbox; `aa __parse` refuses to run otherwise. */
export const isParseWorkerEnv = (env: Readonly<Record<string, string | undefined>>): boolean =>
  env.AA_PARSE === WORKER_ENV.AA_PARSE;

export interface SandboxOptions {
  /** argv that starts the worker, such as `[process.execPath, "__parse"]` in the compiled binary. */
  readonly command: readonly [string, ...string[]];
  readonly limits?: Partial<SandboxLimits>;
  readonly rssProbe?: RssProbe;
  readonly rssSampleMs?: number;
}

/**
 * Parses one file in a separate, killable process (principle P3). The file's bytes go to the
 * child over stdin and the text comes back over stdout; nothing touches disk. The parent kills
 * the child on timeout, on memory over the limit and on output over the limit, accepts only one
 * well-formed, schema-valid reply from a child that exited 0, and never throws.
 */
export async function parseInSandbox(
  job: ParseJob,
  options: SandboxOptions,
): Promise<Result<ParseOutput>> {
  const limits: SandboxLimits = { ...DEFAULT_SANDBOX_LIMITS, ...options.limits };
  if (job.bytes.byteLength > limits.maxInputBytes) return err(SANDBOX_ERRORS.input_too_large);
  try {
    return await runChild(job, options, limits);
  } catch {
    return err(SANDBOX_ERRORS.unexpected);
  }
}

async function runChild(
  job: ParseJob,
  options: SandboxOptions,
  limits: SandboxLimits,
): Promise<Result<ParseOutput>> {
  let child: Bun.Subprocess<Blob, "pipe", "ignore">;
  try {
    child = Bun.spawn([...options.command], {
      stdin: encodeRequest(job),
      stdout: "pipe",
      stderr: "ignore",
      env: { ...WORKER_ENV },
      // Not the caller's folder: from source, Bun would read a bunfig.toml found there.
      cwd: dirname(options.command[0]),
    });
  } catch {
    return err(SANDBOX_ERRORS.spawn_failed);
  }

  let killedFor: SandboxFailure | undefined;
  const kill = (reason: SandboxFailure) => {
    if (killedFor !== undefined) return;
    killedFor = reason;
    child.kill("SIGKILL");
  };
  const timer = setTimeout(() => kill("timeout"), limits.timeoutMs);
  const stopWatchdog = watchRss({
    pid: child.pid,
    maxRssBytes: limits.maxRssBytes,
    probe: options.rssProbe ?? platformRssProbe(),
    intervalMs: options.rssSampleMs ?? DEFAULT_RSS_SAMPLE_MS,
    onExceeded: () => kill("memory_limit"),
  });

  try {
    const stdout = await readCapped(child.stdout, limits.maxOutputBytes);
    if (!stdout.ok && stdout.reason === "over_limit") kill("output_limit");
    const exitCode = await child.exited;
    return settle(killedFor, exitCode, stdout.ok ? stdout.bytes : undefined);
  } finally {
    clearTimeout(timer);
    stopWatchdog();
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
}

function settle(
  killedFor: SandboxFailure | undefined,
  exitCode: number,
  stdout: Uint8Array | undefined,
): Result<ParseOutput> {
  const fail = (reason: SandboxFailure): Result<ParseOutput, AaError> =>
    err(SANDBOX_ERRORS[reason]);
  if (killedFor !== undefined) return fail(killedFor);
  if (exitCode !== 0 || stdout === undefined) return fail("crashed");
  const response = decodeResponse(stdout);
  if (response === undefined) return fail("malformed_output");
  return response.ok ? ok(response.output) : fail(response.failure);
}
