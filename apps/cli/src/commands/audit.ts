import { verifyAuditLog } from "@aa/audit";
import { type AuditVerifyReport, EXIT_CODE, type KeyStorePort, ok } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { renderAuditVerifyText } from "#src/audit/render.ts";
import { DATA_DIR_HELP, dataRootFrom, type Env } from "#src/data-root.ts";
import { PUBLIC_KEY_HELP, parsePublicKey, readPinnedAuditKey } from "#src/engagement/pin.ts";
import { reportError, writeResult } from "#src/output.ts";

/** The exit code for each verdict: only a log checked against a key given exits 0. */
const EXIT_FOR_STATUS: Record<AuditVerifyReport["status"], number> = {
  intact: EXIT_CODE.success,
  consistent: EXIT_CODE.user,
  tampered: EXIT_CODE.security,
};

/**
 * `aa audit verify --engagement <id> [--public-key <base64>] [--data-dir <path>] [--json]`:
 * checks the hash chain and the signed head offline, with no unlock (BUILD-SPEC P1-T5, P8).
 * The key checked against is `--public-key` when given, else the one `aa init` pinned in the OS
 * keychain (engagement/pin.ts). Exit codes:
 * - 0 `intact`: every check passed against that key.
 * - 1 `consistent`: every check passed, but there was no key to check against (no keychain pin,
 *   as on headless Linux, and no `--public-key`), so the seal was checked with its own key. That
 *   proves the log self-consistent, not who signed it: anyone with write access to the data
 *   folder could write a new log and sign it with a key of their own. A script must pass
 *   `--public-key` from a trusted copy to get 0 there.
 * - 2 `tampered`: a check failed; the first problem is printed.
 * - 1 for a usage error too (with `--json`, a bad `--public-key` is an `AaErrorJson` document).
 */
export function registerAudit(
  program: Command,
  deps: { readonly keyStore: KeyStorePort; readonly env: Env },
): void {
  const audit = program.command("audit").description("the engagement's signed audit log");
  audit
    .command("verify")
    .description("check the audit log's hash chain and signed head, offline and without unlocking")
    .requiredOption("--engagement <id>", "engagement id")
    .option(
      "--public-key <base64>",
      `${PUBLIC_KEY_HELP} (default: the key aa init pinned in the OS keychain); with neither, the seal's own key is used and the best verdict is 'consistent' (exit 1)`,
    )
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", "print the report (or the error) as JSON")
    .action(async (options) => {
      const key = parsePublicKey(options.publicKey);
      if (!key.ok) {
        reportError(key.error, options);
        return;
      }
      const pinned =
        key.value === undefined
          ? await readPinnedAuditKey(deps.keyStore, options.engagement)
          : ok(key.value);
      if (!pinned.ok) {
        reportError(pinned.error, options);
        return;
      }
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await verifyAuditLog(dataRoot, options.engagement, {
        publicKey: pinned.value,
      });
      writeResult(result, options, renderAuditVerifyText);
      if (result.ok) process.exitCode = EXIT_FOR_STATUS[result.value.status];
    });
}
