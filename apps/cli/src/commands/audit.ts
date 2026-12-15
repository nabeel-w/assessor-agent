import { homedir } from "node:os";
import { verifyAuditLog } from "@aa/audit";
import { AuditPublicKey, EXIT_CODE } from "@aa/core";
import { type Command, InvalidArgumentError } from "@commander-js/extra-typings";
import { renderAuditVerifyText } from "#src/audit/render.ts";
import { resolveDataRoot } from "#src/data-root.ts";
import { writeResult } from "#src/output.ts";

function parsePublicKey(value: string): Uint8Array {
  if (!AuditPublicKey.safeParse(value).success) {
    throw new InvalidArgumentError("expected a 32-byte Ed25519 public key in base64");
  }
  return Uint8Array.fromBase64(value);
}

/**
 * `aa audit verify --engagement <id> [--public-key <base64>] [--data-dir <path>] [--json]`:
 * checks the hash chain and the signed head offline, with no unlock (BUILD-SPEC P1-T5, P8).
 * An intact log exits 0; a tampered one prints the first problem and exits 2 (security).
 */
export function registerAudit(program: Command): void {
  const audit = program.command("audit").description("the engagement's signed audit log");
  audit
    .command("verify")
    .description("check the audit log's hash chain and signed head, offline and without unlocking")
    .requiredOption("--engagement <id>", "engagement id")
    .option(
      "--public-key <base64>",
      "the engagement's audit public key from a trusted copy (default: the seal's own)",
      parsePublicKey,
    )
    .option("--data-dir <path>", "data root (default: AA_DATA_DIR or the platform default)")
    .option("--json", "print the report (or the error) as JSON")
    .action(async (options) => {
      const dataRoot =
        options.dataDir ??
        resolveDataRoot({ platform: process.platform, env: process.env, homedir: homedir() }).path;
      const result = await verifyAuditLog(dataRoot, options.engagement, {
        publicKey: options.publicKey,
      });
      writeResult(result, options, renderAuditVerifyText);
      if (result.ok && result.value.status === "tampered") process.exitCode = EXIT_CODE.security;
    });
}
