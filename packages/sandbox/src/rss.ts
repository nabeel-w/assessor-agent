import { readCapped } from "#src/read-capped.ts";

/**
 * Reads another process's resident memory, for the sandbox's memory watchdog. No native code:
 * Linux reads /proc, macOS asks `ps`, Windows asks `tasklist`. A probe resolves to undefined when
 * the process is gone or the figure cannot be read; it never throws.
 */
export type RssProbe = (pid: number) => Promise<number | undefined>;

const KIB = 1024;
const MAX_COMMAND_OUTPUT_BYTES = 64 * KIB;

const kibToBytes = (digits: string | undefined): number | undefined => {
  const kib = digits === undefined || digits === "" ? Number.NaN : Number(digits);
  return Number.isSafeInteger(kib) ? kib * KIB : undefined;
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

async function commandOutput(argv: readonly string[]): Promise<string | undefined> {
  try {
    const child = Bun.spawn([...argv], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
    const [read, code] = await Promise.all([
      readCapped(child.stdout, MAX_COMMAND_OUTPUT_BYTES),
      child.exited,
    ]);
    return code === 0 && read.ok ? new TextDecoder().decode(read.bytes) : undefined;
  } catch {
    return undefined;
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
  parsePsRss((await commandOutput(["ps", "-o", "rss=", "-p", String(pid)])) ?? "");

const windowsProbe: RssProbe = async (pid) =>
  parseTasklistRss(
    (await commandOutput(["tasklist", "/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"])) ?? "",
    pid,
  );

const unsupportedProbe: RssProbe = async () => undefined;

/** The RSS probe for a platform; on any platform other than these three it never reads a value. */
export function platformRssProbe(platform: NodeJS.Platform = process.platform): RssProbe {
  if (platform === "linux") return linuxProbe;
  if (platform === "darwin") return darwinProbe;
  if (platform === "win32") return windowsProbe;
  return unsupportedProbe;
}
