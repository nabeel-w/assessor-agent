import { parseInSandbox, type RssProbe, SANDBOX_ERRORS } from "@aa/sandbox";
import type { DoctorCheck } from "#src/doctor/report.ts";

/** Synthetic text the check sends through the sandbox; never client data. */
const SAMPLE = "aa doctor: parse sandbox check";
const CHECK_TIMEOUT_MS = 15_000;

export interface SandboxCheckInput {
  readonly command: readonly [string, ...string[]];
  readonly rssProbe?: RssProbe;
}

const failed = (detail: string): DoctorCheck => ({ name: "sandbox", status: "failed", detail });

/**
 * Starts the parse worker the way ingest will and round-trips a synthetic text file through it.
 * The sandbox refuses to run when its memory watchdog cannot read memory on this platform, or
 * when it cannot put the OS limit on the worker's tree, so a pass also means both are active.
 */
export async function checkSandbox(input: SandboxCheckInput): Promise<DoctorCheck> {
  const result = await parseInSandbox(
    { mediaType: "text/plain", bytes: new TextEncoder().encode(SAMPLE) },
    {
      command: input.command,
      limits: { timeoutMs: CHECK_TIMEOUT_MS },
      ...(input.rssProbe === undefined ? {} : { rssProbe: input.rssProbe }),
    },
  );
  if (!result.ok && result.error === SANDBOX_ERRORS.watchdog_unavailable) {
    return failed("memory watchdog cannot read process memory");
  }
  if (!result.ok && result.error === SANDBOX_ERRORS.containment_unavailable) {
    return failed("cannot put the OS memory limit on the parse worker");
  }
  if (!result.ok) return failed(`parse worker failed (${result.error.code})`);
  if (result.value.segments[0]?.text !== SAMPLE) return failed("parse worker answered wrongly");
  return { name: "sandbox", status: "ok", detail: "parse worker answered; memory watchdog active" };
}
