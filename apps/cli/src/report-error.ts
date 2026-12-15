import { type AaError, exitCodeFor } from "@aa/core";

/** Prints an AaError's fixed message on stderr and sets the exit code from its code. */
export function reportError(error: AaError): void {
  process.stderr.write(`aa: ${error.message} (${error.code})\n`);
  process.exitCode = exitCodeFor(error.code);
}
