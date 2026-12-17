import {
  aaError,
  err,
  ok,
  type RedactionNotice,
  type RedactionScreen,
  type Result,
} from "@aa/core";
import type { DecidedControls } from "#src/decided.ts";

/**
 * The redaction check on export (FR-49, PRD task 14; SR-10): every justification the matrix and
 * the report are about to write is screened. A secret stops the export (exit 2), naming the
 * controls, so no credential found in the evidence is echoed into a deliverable. Personal
 * information is listed for the assessor to check, since a report may need a name or a role.
 */

const holdsSecret = (ismIds: readonly string[]) =>
  aaError(
    "SECURITY_REFUSED",
    `A justification to export holds a secret (a password, key or token): ${ismIds.join(", ")}. Take it out of the decision (aa review), then export again`,
  );

/** What the screen finds in the exported justifications, once per control, kind and look. */
export function screenJustifications(
  decided: DecidedControls,
  screen: RedactionScreen,
): Result<RedactionNotice[]> {
  const found = decided.rows.flatMap(({ control, justification }) =>
    (justification === undefined ? [] : screen(justification)).map(
      ({ kind, what }): RedactionNotice => ({ ismId: control.ismId, kind, what }),
    ),
  );
  const notices = [...new Map(found.map((n) => [`${n.ismId}\n${n.kind}\n${n.what}`, n])).values()];
  const secrets = [...new Set(notices.filter((n) => n.kind === "secret").map((n) => n.ismId))];
  return secrets.length > 0 ? err(holdsSecret(secrets)) : ok(notices);
}
