import { verifyAuditLog } from "@aa/audit";
import {
  type AuditExportReport,
  type AuditVerifyReport,
  EXIT_CODE,
  type ExpectedHead,
  type KeyStorePort,
  ok,
  parseExpectedHead,
  type Result,
} from "@aa/core";
import { exportAuditTrail } from "@aa/export";
import type { Command } from "@commander-js/extra-typings";
import { renderAuditVerifyText } from "#src/audit/render.ts";
import { renderAuditExportText } from "#src/audit/seal-render.ts";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { PUBLIC_KEY_HELP, parsePublicKey, readPinnedAuditKey } from "#src/engagement/pin.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import { auditSigner } from "#src/engagement/signer.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

/** The exit code for each verdict: only a log (or pack) checked against a key given exits 0. */
export const EXIT_FOR_STATUS: Record<AuditVerifyReport["status"], number> = {
  intact: EXIT_CODE.success,
  consistent: EXIT_CODE.user,
  tampered: EXIT_CODE.security,
};

/**
 * Checks the log against `given`, else the key `aa init` pinned in the OS keychain, else its own;
 * and, when one is given, against a head recorded outside the data folder (issue #100).
 */
export async function verifyTrail(
  dataRoot: string,
  engagementId: string,
  given: Uint8Array | undefined,
  keyStore: KeyStorePort,
  expectedHead?: ExpectedHead,
): Promise<Result<AuditVerifyReport>> {
  const pinned = given === undefined ? await readPinnedAuditKey(keyStore, engagementId) : ok(given);
  if (!pinned.ok) return pinned;
  return verifyAuditLog(dataRoot, engagementId, { publicKey: pinned.value, expectedHead });
}

/** `--expect-head`, parsed when given. */
const expectedHeadOption = (text: string | undefined): Result<ExpectedHead | undefined> =>
  text === undefined ? ok(undefined) : parseExpectedHead(text);

/** Writes the audit trail, decrypted, as JSON Lines to the new file `out` (`aa audit export`). */
export async function exportTrail(
  opened: OpenEngagement,
  out: string,
): Promise<Result<AuditExportReport>> {
  const signer = await auditSigner(opened.manifest, opened.session);
  if (!signer.ok) return signer;
  const { store, log } = opened;
  return exportAuditTrail({ store, log, publicKey: signer.value.publicKey, out });
}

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
 *
 * Every check above passes on an older database and seal put back together. `--expect-head
 * <entries>:<hash>` closes that (issue #100): the head printed as `record` by an earlier verify,
 * or the `audit` entry of a sealed pack's manifest, kept outside the data folder. A log that does
 * not reach it is `tampered` (`rolled_back`).
 *
 * `aa audit export --engagement <id> --out <file>` (FR-36) unlocks the engagement and writes its
 * audit trail, decrypted, as JSON Lines to a new file, up to the signed head; recorded as
 * `audit.exported`.
 */
export function registerAudit(program: Command, deps: CommandDeps): void {
  const audit = program.command("audit").description("the engagement's signed audit log");
  audit
    .command("verify")
    .description("check the audit log's hash chain and signed head, offline and without unlocking")
    .requiredOption("--engagement <id>", "engagement id")
    .option(
      "--public-key <base64>",
      `${PUBLIC_KEY_HELP} (default: the key aa init pinned in the OS keychain); with neither, the seal's own key is used and the best verdict is 'consistent' (exit 1)`,
    )
    .option(
      "--expect-head <entries>:<hash>",
      "a head recorded earlier, outside the data folder; a log that does not reach it is tampered",
    )
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", "print the report (or the error) as JSON")
    .action(async (options) => {
      const key = parsePublicKey(options.publicKey);
      if (!key.ok) {
        reportError(key.error, options);
        return;
      }
      const expected = expectedHeadOption(options.expectHead);
      if (!expected.ok) {
        reportError(expected.error, options);
        return;
      }
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await verifyTrail(
        dataRoot,
        options.engagement,
        key.value,
        deps.keyStore,
        expected.value,
      );
      writeResult(result, options, renderAuditVerifyText);
      if (result.ok) process.exitCode = EXIT_FOR_STATUS[result.value.status];
    });
  audit
    .command("export")
    .description("write the audit trail, decrypted, as JSON Lines to a new file")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .requiredOption("--out <file>", "a new file for the trail (its folder must exist)")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        exportTrail(opened, options.out),
      );
      writeResult(result, options, renderAuditExportText);
    });
}
