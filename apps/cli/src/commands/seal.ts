import type { ClockPort, KeyStorePort, Result, SealReport, SealVerifyReport } from "@aa/core";
import { sealEngagement, verifySealedPack } from "@aa/export";
import type { Command } from "@commander-js/extra-typings";
import { renderSealText, renderSealVerifyText } from "#src/audit/seal-render.ts";
import { EXIT_FOR_STATUS } from "#src/commands/audit.ts";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { PUBLIC_KEY_HELP, parsePublicKey, readPinnedAuditKey } from "#src/engagement/pin.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import { auditSigner } from "#src/engagement/signer.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

/**
 * The pack checked against `given`, else against the key `aa init` pinned in the OS keychain for
 * the engagement its manifest names (read once the manifest's own signature verified), else
 * against the manifest's own key.
 */
export async function verifyPack(
  folder: string,
  given: Uint8Array | undefined,
  keyStore: KeyStorePort,
): Promise<Result<SealVerifyReport>> {
  if (given !== undefined) return verifySealedPack(folder, { publicKey: given });
  const unpinned = await verifySealedPack(folder);
  if (!unpinned.ok || unpinned.value.engagementId === null) return unpinned;
  const pinned = await readPinnedAuditKey(keyStore, unpinned.value.engagementId);
  if (!pinned.ok || pinned.value === undefined) return pinned.ok ? unpinned : pinned;
  return verifySealedPack(folder, { publicKey: pinned.value });
}

/** Seals the engagement into a signed pack in the new folder `out` (`aa seal create`). */
export async function sealPack(
  opened: OpenEngagement,
  clock: ClockPort,
  out: string,
): Promise<Result<SealReport>> {
  const signer = await auditSigner(opened.manifest, opened.session);
  if (!signer.ok) return signer;
  return sealEngagement({ store: opened.store, log: opened.log, signer: signer.value, clock, out });
}

/**
 * `aa seal --engagement <id> --out <folder>` (FR-36): unlocks the engagement, checks every
 * evidence copy against its SHA-256 and writes a sealed pack to a new folder: its exports, its
 * decrypted audit trail and a manifest signed with its audit key; recorded as `engagement.sealed`.
 * `aa seal verify <folder> [--public-key]` checks a pack offline with no unlock; exit codes as
 * `aa audit verify`: 0 intact, 1 consistent (no key to check against), 2 tampered.
 */
export function registerSeal(program: Command, deps: CommandDeps): void {
  const seal = program
    .command("seal")
    .description("seal an engagement into a signed pack, or check a pack offline");
  seal
    .command("create", { isDefault: true })
    .description("write the exports, the audit trail and a signed manifest to a new folder")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .requiredOption("--out <folder>", "a new folder for the sealed pack (its parent must exist)")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        sealPack(opened, deps.clock, options.out),
      );
      writeResult(result, options, renderSealText);
    });
  seal
    .command("verify")
    .description("check a sealed pack offline: its signature and every file in it")
    .argument("<folder>", "the sealed pack's folder")
    .option(
      "--public-key <base64>",
      `${PUBLIC_KEY_HELP} (default: the key aa init pinned in the OS keychain); with neither, the manifest's own key is used and the best verdict is 'consistent' (exit 1)`,
    )
    .option("--json", JSON_HELP)
    .action(async (folder, options) => {
      const key = parsePublicKey(options.publicKey);
      if (!key.ok) return reportError(key.error, options);
      const result = await verifyPack(folder, key.value, deps.keyStore);
      writeResult(result, options, renderSealVerifyText);
      if (result.ok) process.exitCode = EXIT_FOR_STATUS[result.value.status];
    });
}
