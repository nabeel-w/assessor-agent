import { dirname } from "node:path";
import { type AaError, err, ok, type ParseOutput, type Result } from "@aa/core";
import { SANDBOX_ERRORS, type SandboxFailure } from "#src/errors.ts";
import { DEFAULT_RSS_SAMPLE_MS, DEFAULT_SANDBOX_LIMITS, type SandboxLimits } from "#src/limits.ts";
import { trackProcessGroup, usesProcessGroup } from "#src/process-group.ts";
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

/** Probes that have read this process's RSS once, so the platform is known to support them. */
const workingProbes = new WeakSet<RssProbe>();

/**
 * True when the probe can read memory on this platform, tried on this process. The memory limit
 * is only as good as the probe, so a parse never starts without one that works.
 */
async function probeWorks(probe: RssProbe): Promise<boolean> {
  if (workingProbes.has(probe)) return true;
  const rss = await probe(process.pid).catch(() => undefined);
  if (rss === undefined) return false;
  workingProbes.add(probe);
  return true;
}

/**
 * Parses one file in a separate, killable process (principle P3). The file's bytes go to the
 * child over stdin and the text comes back over stdout; nothing touches disk. The parent refuses
 * to start a child whose memory it cannot read; kills the child, and on Linux and macOS its whole
 * process group, on timeout, on memory over the limit, when the memory reading fails and on
 * output over the limit; always returns by the time limit; accepts only one well-formed,
 * schema-valid reply from a child that exited 0; and never throws.
 */
export async function parseInSandbox(
  job: ParseJob,
  options: SandboxOptions,
): Promise<Result<ParseOutput>> {
  const limits: SandboxLimits = { ...DEFAULT_SANDBOX_LIMITS, ...options.limits };
  if (job.bytes.byteLength > limits.maxInputBytes) return err(SANDBOX_ERRORS.input_too_large);
  try {
    const probe = options.rssProbe ?? platformRssProbe();
    if (!(await probeWorks(probe))) return err(SANDBOX_ERRORS.watchdog_unavailable);
    return await runChild(job, { ...options, rssProbe: probe }, limits);
  } catch {
    return err(SANDBOX_ERRORS.unexpected);
  }
}

/**
 * The request as a stream, so the file's bytes reach the pipe without a combined copy, and the
 * function that ends it early so nothing more is queued for a child that was killed.
 */
function requestStream(job: ParseJob): { stream: ReadableStream<Uint8Array>; stop: () => void } {
  const parts = [...encodeRequest(job)];
  let source: ReadableStreamDefaultController<Uint8Array> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      source = controller;
    },
    pull(controller) {
      const part = parts.shift();
      if (part === undefined) controller.close();
      else controller.enqueue(part);
    },
    cancel() {
      parts.length = 0;
    },
  });
  const stop = () => {
    parts.length = 0;
    try {
      source?.error(new Error("parse worker killed"));
    } catch {
      // Already closed or errored.
    }
  };
  return { stream, stop };
}

async function runChild(
  job: ParseJob,
  options: SandboxOptions & { readonly rssProbe: RssProbe },
  limits: SandboxLimits,
): Promise<Result<ParseOutput>> {
  const request = requestStream(job);
  const grouped = usesProcessGroup();
  let child: Bun.Subprocess<ReadableStream<Uint8Array>, "pipe", "ignore">;
  try {
    child = Bun.spawn([...options.command], {
      stdin: request.stream,
      stdout: "pipe",
      stderr: "ignore",
      env: { ...WORKER_ENV },
      // Not the caller's folder: from source, Bun would read a bunfig.toml found there.
      cwd: dirname(options.command[0]),
      // Its own session and process group on Linux and macOS, so a kill reaches its children.
      detached: grouped,
    });
  } catch {
    return err(SANDBOX_ERRORS.spawn_failed);
  }

  const killGroup = grouped ? trackProcessGroup(child.pid) : () => undefined;
  const isAlive = () => child.exitCode === null && child.signalCode === null;
  const killTree = () => {
    killGroup();
    if (isAlive()) child.kill("SIGKILL");
  };
  const abort = new AbortController();
  let killedFor: SandboxFailure | undefined;
  const kill = (reason: SandboxFailure) => {
    if (killedFor !== undefined) return;
    killedFor = reason;
    killTree();
    // A process that inherited the pipes may hold them open after the kill (on Windows, or
    // after it left the group): stop reading so the parent returns now, not when it exits.
    abort.abort();
    request.stop();
  };
  const timer = setTimeout(() => kill("timeout"), limits.timeoutMs);
  const stopWatchdog = watchRss({
    pid: child.pid,
    maxRssBytes: limits.maxRssBytes,
    probe: options.rssProbe,
    intervalMs: options.rssSampleMs ?? DEFAULT_RSS_SAMPLE_MS,
    isAlive,
    onExceeded: () => kill("memory_limit"),
    onUnavailable: () => kill("watchdog_unavailable"),
  });

  try {
    const stdout = await readCapped(child.stdout, limits.maxOutputBytes, abort.signal);
    if (!stdout.ok && stdout.reason === "over_limit") kill("output_limit");
    const exitCode = await child.exited;
    return settle(killedFor, exitCode, stdout.ok ? stdout.bytes : undefined);
  } finally {
    clearTimeout(timer);
    stopWatchdog();
    killTree();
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
