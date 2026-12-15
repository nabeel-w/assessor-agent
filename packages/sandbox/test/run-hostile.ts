import { join } from "node:path";
import type { ParseOutput, Result } from "@aa/core";
import type { SandboxLimits } from "#src/limits.ts";
import { parseInSandbox } from "#src/runner.ts";

const HOSTILE_WORKER = join(import.meta.dir, "hostile-worker.ts");

export const SAMPLE = new TextEncoder().encode("synthetic evidence line one\nline two\n");

/** Runs one stand-in worker mode through the real sandbox parent. */
export function runHostile(
  mode: string,
  limits: Partial<SandboxLimits> = {},
  bytes: Uint8Array = SAMPLE,
): Promise<Result<ParseOutput>> {
  return parseInSandbox(
    { mediaType: "text/plain", bytes },
    { command: [process.execPath, HOSTILE_WORKER, mode], limits, rssSampleMs: 20 },
  );
}
