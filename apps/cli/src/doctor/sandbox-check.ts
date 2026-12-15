import { parseInSandbox, platformRssProbe, type RssProbe } from "@aa/sandbox";
import type { DoctorCheck } from "#src/doctor/report.ts";

/** Synthetic text the check sends through the sandbox; never client data. */
const SAMPLE = "aa doctor: parse sandbox check\n";
const CHECK_TIMEOUT_MS = 15_000;

export interface SandboxCheckInput {
  readonly command: readonly [string, ...string[]];
  readonly rssProbe?: RssProbe;
}

const failed = (detail: string): DoctorCheck => ({ name: "sandbox", status: "failed", detail });

/**
 * Starts the parse worker the way ingest will, round-trips a synthetic text file through it, and
 * checks that the memory watchdog can read a process's RSS on this platform.
 */
export async function checkSandbox(input: SandboxCheckInput): Promise<DoctorCheck> {
  const result = await parseInSandbox(
    { mediaType: "text/plain", bytes: new TextEncoder().encode(SAMPLE) },
    { command: input.command, limits: { timeoutMs: CHECK_TIMEOUT_MS } },
  );
  if (!result.ok) return failed(`parse worker failed (${result.error.code})`);
  if (result.value.segments[0]?.text !== SAMPLE) return failed("parse worker answered wrongly");
  const rss = await (input.rssProbe ?? platformRssProbe())(process.pid);
  if (rss === undefined) return failed("memory watchdog cannot read process memory");
  return { name: "sandbox", status: "ok", detail: "parse worker answered; memory watchdog active" };
}
