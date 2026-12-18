import { KiB } from "@aa/core";
import { readCapped } from "#src/read-capped.ts";

/**
 * Reads another process's resident memory, for the sandbox's memory watchdog. No native code:
 * Linux reads /proc, macOS asks `ps`, Windows asks `tasklist`. A probe resolves to undefined when
 * the process is gone or the figure cannot be read; it never throws.
 */
export type RssProbe = (pid: number) => Promise<number | undefined>;

const MAX_COMMAND_OUTPUT_BYTES = 64 * KiB;
/** How long `ps` or `tasklist` may take before it is killed and the sample counts as failed. */
export const COMMAND_DEADLINE_MS = 2_000;

const kibToBytes = (digits: string | undefined): number | undefined => {
  const kib = digits === undefined || digits === "" ? Number.NaN : Number(digits);
  return Number.isSafeInteger(kib) ? kib * KiB : undefined;
};

/** `VmRSS:     1234 kB` from /proc/<pid>/status. */
export const parseProcStatusRss = (status: string): number | undefined =>
  kibToBytes(/^VmRSS:\s+(\d+)\s+kB$/m.exec(status)?.[1]);

/** Output of `ps -o rss= -p <pid>`: the RSS in KiB. */
export const parsePsRss = (output: string): number | undefined =>
  kibToBytes(/^\s*(\d+)\s*$/.exec(output)?.[1]);

/**
 * One CSV row of `tasklist /FI "PID eq <pid>" /FO CSV /NH`; the last field is the working set,
 * such as "45,678 K". Thousands separators vary with the locale, so every non-digit is dropped.
 */
export function parseTasklistRss(output: string, pid: number): number | undefined {
  const row = output
    .split(/\r?\n/)
    .map((line) => [...line.matchAll(/"([^"]*)"/g)].map((m) => m[1] ?? ""))
    .find((fields) => fields[1] === String(pid));
  return kibToBytes(row?.at(-1)?.replace(/\D/g, ""));
}

/**
 * Runs a system tool by its absolute path in a fixed folder, never by a name looked up on PATH or
 * in the current folder (during ingest that may be a client's evidence folder). A tool that has
 * not answered by `deadlineMs` is killed and gives no output, so a stuck probe cannot leave the
 * worker unwatched (#86).
 */
export async function commandOutput(
  argv: readonly string[],
  cwd: string,
  deadlineMs: number = COMMAND_DEADLINE_MS,
): Promise<string | undefined> {
  const late = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const child = Bun.spawn([...argv], { cwd, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
    timer = setTimeout(() => {
      late.abort();
      child.kill("SIGKILL");
    }, deadlineMs);
    const [read, code] = await Promise.all([
      readCapped(child.stdout, MAX_COMMAND_OUTPUT_BYTES, late.signal),
      child.exited,
    ]);
    if (late.signal.aborted) return undefined;
    return code === 0 && read.ok ? new TextDecoder().decode(read.bytes) : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

const linuxProbe: RssProbe = async (pid) => {
  try {
    return parseProcStatusRss(await Bun.file(`/proc/${pid}/status`).text());
  } catch {
    return undefined;
  }
};

const darwinProbe: RssProbe = async (pid) =>
  parsePsRss((await commandOutput(["/bin/ps", "-o", "rss=", "-p", String(pid)], "/")) ?? "");

/** `%SystemRoot%\System32`, falling back to the usual place when the variable is unset. */
export const windowsSystem32 = (env: Readonly<Record<string, string | undefined>>): string =>
  `${env.SystemRoot || "C:\\Windows"}\\System32`;

const windowsProbe: RssProbe = async (pid) => {
  const system32 = windowsSystem32(process.env);
  const argv = [`${system32}\\tasklist.exe`, "/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"];
  return parseTasklistRss((await commandOutput(argv, system32)) ?? "", pid);
};

const unsupportedProbe: RssProbe = async () => undefined;

/** The RSS probe for a platform; on any platform other than these three it never reads a value. */
export function platformRssProbe(platform: NodeJS.Platform = process.platform): RssProbe {
  if (platform === "linux") return linuxProbe;
  if (platform === "darwin") return darwinProbe;
  if (platform === "win32") return windowsProbe;
  return unsupportedProbe;
}
