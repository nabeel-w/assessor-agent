import { fixedClock } from "@aa/core";
import { createLogger, type Logger } from "#src/logger.ts";

/** A logger writing to memory, with a fixed clock, for tests. */
export function captureLogger(debug = false): { logger: Logger; lines: string[] } {
  const lines: string[] = [];
  const logger = createLogger({
    debug,
    clock: fixedClock("2026-12-15T00:00:00Z"),
    sink: { write: (line: string) => lines.push(line) },
  });
  return { logger, lines };
}
