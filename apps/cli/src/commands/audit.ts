import { homedir } from "node:os";
import { verifyAuditLog } from "@aa/audit";
import { AuditPublicKey, type AuditVerifyReport, aaError, EXIT_CODE } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { renderAuditVerifyText } from "#src/audit/render.ts";
import { resolveDataRoot } from "#src/data-root.ts";
import { reportError, writeResult } from "#src/output.ts";

const BAD_PUBLIC_KEY = aaError(
  "USER_INVALID_ARGUMENT",
  "--public-key: expected a 32-byte Ed25519 public key in base64",
);

/** The exit code for each verdict: only a log checked against a key given exits 0. */
const EXIT_FOR_STATUS: Record<AuditVerifyReport["status"], number> = {
  intact: EXIT_CODE.success,
  consistent: EXIT_CODE.user,
  tampered: EXIT_CODE.security,
};

/**
 * `aa audit verify --engagement <id> [--public-key <base64>] [--data-dir <path>] [--json]`:
 * checks the hash chain and the signed head offline, with no unlock (BUILD-SPEC P1-T5, P8).
 * Exit codes:
 * - 0 `intact`: every check passed against the public key given with `--public-key`.
 * - 1 `consistent`: every check passed, but no public key was given, so the seal was checked
 *   with its own key. That proves the log self-consistent, not who signed it: anyone with write
 *   access to the data folder could write a new log and sign it with a key of their own. A
 *   script must pass `--public-key` from a trusted copy to get 0.
 * - 2 `tampered`: a check failed; the first problem is printed.
 * - 1 for a usage error too (with `--json`, a bad `--public-key` is an `AaErrorJson` document).
 */
export function registerAudit(program: Command): void {
  const audit = program.command("audit").description("the engagement's signed audit log");
  audit
    .command("verify")
    .description("check the audit log's hash chain and signed head, offline and without unlocking")
    .requiredOption("--engagement <id>", "engagement id")
    .option(
      "--public-key <base64>",
      "the engagement's audit public key from a trusted copy; without it, the seal's own key is used and the best verdict is 'consistent' (exit 1)",
    )
    .option("--data-dir <path>", "data root (default: AA_DATA_DIR or the platform default)")
    .option("--json", "print the report (or the error) as JSON")
    .action(async (options) => {
      const key = options.publicKey;
      if (key !== undefined && !AuditPublicKey.safeParse(key).success) {
        reportError(BAD_PUBLIC_KEY, options);
        return;
      }
      const dataRoot =
        options.dataDir ??
        resolveDataRoot({ platform: process.platform, env: process.env, homedir: homedir() }).path;
      const result = await verifyAuditLog(dataRoot, options.engagement, {
        publicKey: key === undefined ? undefined : Uint8Array.fromBase64(key),
      });
      writeResult(result, options, renderAuditVerifyText);
      if (result.ok) process.exitCode = EXIT_FOR_STATUS[result.value.status];
    });
}
