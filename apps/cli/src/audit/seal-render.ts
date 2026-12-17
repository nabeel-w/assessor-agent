import type { AuditExportReport, SealProblemKind, SealReport, SealVerifyReport } from "@aa/core";
import { row, VERDICT } from "#src/audit/render.ts";

/** One plain sentence per problem, for the text output; `--json` gives the kind itself. */
const PROBLEM_TEXT: Record<SealProblemKind, string> = {
  manifest_missing: "the signed manifest (manifest.json) is missing",
  manifest_malformed: "the signed manifest is not a valid manifest",
  public_key_mismatch: "the manifest was signed with a key other than the one given",
  signature_invalid: "the manifest's signature does not verify",
  file_missing: "a file the manifest lists is missing",
  file_changed: "a file is not as the manifest lists it (changed)",
  file_unlisted: "the pack holds a file the manifest does not list",
};

/** What `consistent` does not prove, said plainly. */
const UNPINNED_WARNING =
  "  The manifest was checked with its own key. Anyone could write a pack and sign it with\n" +
  "  their own key. Pass --public-key from a trusted copy.\n";

/** Plain-text `aa seal`: what the new pack holds and how to check it. */
export function renderSealText(report: SealReport): string {
  return [
    `Sealed engagement ${report.engagementId} into a new pack\n`,
    row("evidence", `${report.evidence} files, each copy checked against its SHA-256`),
    row("exports", String(report.exports)),
    row("audit", `${report.auditEntries} entries, head ${report.auditHead}`),
    row("manifest", report.manifestSha256),
    row("key", report.publicKeyFingerprint),
    "  Check it offline with: aa seal verify <folder> --public-key <the engagement's key>\n",
  ].join("");
}

/** Plain-text `aa seal verify`: the verdict, the first problem if any, then what was checked. */
export function renderSealVerifyText(report: SealVerifyReport): string {
  const of = report.engagementId === null ? "" : ` of engagement ${report.engagementId}`;
  const lines = [`Sealed pack${of}: ${VERDICT[report.status]}\n`];
  if (report.status === "consistent") lines.push(UNPINNED_WARNING);
  if (report.problem !== null) {
    const at = report.problem.path === null ? "" : ` (${report.problem.path})`;
    lines.push(row("problem", `${PROBLEM_TEXT[report.problem.kind]}${at}`));
  }
  if (report.engagementId !== null) {
    lines.push(row("files", String(report.files)));
    lines.push(row("evidence", String(report.evidence)));
  }
  if (report.auditEntries !== null) lines.push(row("audit", `${report.auditEntries} entries`));
  if (report.sealedAt !== null) lines.push(row("sealed at", report.sealedAt));
  if (report.publicKeyFingerprint !== null) {
    const source = report.pinned
      ? "the key given, or pinned in the keychain at aa init"
      : "the manifest's own key: compare with your recorded copy, or pass --public-key";
    lines.push(row("key", `${report.publicKeyFingerprint} (${source})`));
  }
  return lines.join("");
}

/** Plain-text `aa audit export`. */
export const renderAuditExportText = (report: AuditExportReport): string =>
  `Wrote ${report.entries} audit entries of engagement ${report.engagementId}, ending at the signed head ${report.head}\n`;
