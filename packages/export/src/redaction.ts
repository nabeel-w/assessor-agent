import {
  aaError,
  type ExportedText,
  err,
  ok,
  type RedactionNotice,
  type RedactionScreen,
  type Result,
} from "@aa/core";
import type { DecidedControl, DecidedControls } from "#src/decided.ts";

/**
 * The redaction check on export (FR-49, PRD task 14; SR-10): every piece of free text the matrix
 * and the report are about to write is screened, the justification and the assessor's control
 * details alike (#172, #173). A secret stops the export (exit 2), naming the controls, so no
 * credential found in the evidence is echoed into a deliverable. Personal information is listed
 * for the assessor to check, since a report may need a name or a role.
 */

const holdsSecret = (ismIds: readonly string[]) =>
  aaError(
    "SECURITY_REFUSED",
    `Text to export holds a secret (a password, key or token): ${ismIds.join(", ")}. Take it out of the decision or the control's details (aa review), then export again`,
  );

/** Each field of free text `row` puts in an export, with its text. */
function exportedText(row: DecidedControl): [ExportedText, string][] {
  const { details } = row;
  const fields: [ExportedText, string | undefined][] = [
    ["justification", row.justification],
    ["implementation", details?.implementation],
    ["provider", details?.provider],
    ["businessDecision", details?.businessDecision],
    ["remediation", details?.remediation],
  ];
  return fields.flatMap(([field, value]) => (value === undefined ? [] : [[field, value]]));
}

/** What the screen finds in the exported text, once per control, field, kind and look. */
export function screenExportedText(
  decided: DecidedControls,
  screen: RedactionScreen,
): Result<RedactionNotice[]> {
  const found = decided.rows.flatMap((row) =>
    exportedText(row).flatMap(([field, value]) =>
      screen(value).map(
        ({ kind, what }): RedactionNotice => ({ ismId: row.control.ismId, field, kind, what }),
      ),
    ),
  );
  const key = (n: RedactionNotice) => [n.ismId, n.field, n.kind, n.what].join("\n");
  const notices = [...new Map(found.map((n) => [key(n), n])).values()];
  const secrets = [...new Set(notices.filter((n) => n.kind === "secret").map((n) => n.ismId))];
  return secrets.length > 0 ? err(holdsSecret(secrets)) : ok(notices);
}

/** The decided controls with no written justification (#173), for the assessor to justify. */
export const unjustifiedControls = (decided: DecidedControls): string[] =>
  decided.rows.filter((row) => row.justification === undefined).map((row) => row.control.ismId);
