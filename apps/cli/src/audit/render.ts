import { type AuditProblemKind, type AuditVerifyReport, expectedHeadText } from "@aa/core";

/** One plain sentence per problem, for the text output; `--json` gives the kind itself. */
const PROBLEM_TEXT: Record<AuditProblemKind, string> = {
  seal_missing: "the signed seal (audit/seal.json) is missing",
  seal_malformed: "the signed seal is not a valid seal file",
  seal_other_engagement: "the signed seal belongs to another engagement",
  public_key_mismatch: "the seal was signed with a key other than the one given",
  signature_invalid: "the seal's signature does not verify",
  entry_malformed: "an entry is not a valid audit entry",
  sequence_gap: "an entry is missing, repeated or out of order",
  chain_broken: "an entry does not link to the one before it (edited, moved or replayed)",
  head_mismatch: "the last signed entry does not match the signed head (edited)",
  truncated: "entries the seal signed are missing from the end",
  unsigned_entries: "entries follow the signed head (an interrupted write or an older seal)",
  rolled_back: "the log does not reach the head recorded earlier (an older state put back)",
};

/** What to do with the head printed as `record` (issue #100). */
const RECORD_HINT = "(keep outside the data folder; check with --expect-head)";

/** One labelled line of a report. */
export const row = (label: string, value: string): string => `  ${label.padEnd(12)}${value}\n`;

/** The verdict of a verify, in words. */
export const VERDICT: Record<AuditVerifyReport["status"], string> = {
  intact: "intact",
  consistent: "consistent, but NOT verified: no public key was given",
  tampered: "TAMPERED",
};

/** What `consistent` does not prove, said plainly. */
const UNPINNED_WARNING =
  "  The seal was checked with its own key. Anyone with write access to the data folder could\n" +
  "  write a new log and sign it with their own key. Pass --public-key from a trusted copy.\n";

/** Plain-text `aa audit verify`: the verdict, the first problem if any, then what was checked. */
export function renderAuditVerifyText(report: AuditVerifyReport): string {
  const lines = [`Audit log of engagement ${report.engagementId}: ${VERDICT[report.status]}\n`];
  if (report.status === "consistent") lines.push(UNPINNED_WARNING);
  if (report.problem !== null) {
    const at = report.problem.seq === null ? "" : ` (entry ${report.problem.seq})`;
    lines.push(row("problem", `${PROBLEM_TEXT[report.problem.kind]}${at}`));
  }
  const signed = report.signedEntries === null ? "" : `, ${report.signedEntries} signed`;
  lines.push(row("entries", `${report.entries}${signed}`));
  if (report.head !== null) lines.push(row("head", report.head));
  if (report.problem === null && report.head !== null && report.signedEntries !== null) {
    const head = expectedHeadText({ entries: report.signedEntries, head: report.head });
    lines.push(row("record", `${head} ${RECORD_HINT}`));
  }
  if (report.signedAt !== null) lines.push(row("signed at", report.signedAt));
  if (report.publicKeyFingerprint !== null) {
    const source = report.pinned
      ? "the key given, or pinned in the keychain at aa init"
      : "the seal's own key: compare with your recorded copy, or pass --public-key";
    lines.push(row("key", `${report.publicKeyFingerprint} (${source})`));
  }
  return lines.join("");
}
