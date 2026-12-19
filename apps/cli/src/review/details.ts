import {
  aaError,
  type ClockPort,
  ControlDetails,
  ControlDetailsId,
  detailsFieldsSet,
  err,
  ok,
  type Result,
} from "@aa/core";
import { CONTROL_DETAILS_TABLE } from "@aa/store";
import type { DetailsRequest } from "@aa/ui";
import type { OpenEngagement } from "#src/engagement/session.ts";

const INVALID = aaError(
  "USER_INVALID_ARGUMENT",
  "The details are not valid: each method once, a provider named only when a provider is responsible, dates as YYYY-MM-DD",
);
const NOT_QUEUED = aaError("USER_NOT_FOUND", "The control is not in the review queue");

/**
 * Records an assessor's details on a control (#172, #173; principle P4): the review screen's
 * details form, never the model. `control.details_recorded`, which names the fields set and never
 * their text, is written first, so no record is stored without one; then the record. Only
 * controls in the review queue (in scope) take details.
 */
export async function recordControlDetails(
  opened: OpenEngagement,
  request: DetailsRequest,
  who: {
    readonly assessor: string;
    readonly clock: ClockPort;
    readonly inScope: ReadonlySet<string>;
  },
): Promise<Result<ControlDetails>> {
  if (!who.inScope.has(request.ismId)) return err(NOT_QUEUED);
  const parsed = ControlDetails.safeParse({
    ...request,
    id: ControlDetailsId.generate(),
    assessor: who.assessor,
    at: who.clock.now().toString(),
  });
  if (!parsed.success) return err(INVALID);
  const details = parsed.data;
  const audited = await opened.log.append("assessor", {
    action: "control.details_recorded",
    payload: { detailsId: details.id, ismId: details.ismId, fields: detailsFieldsSet(details) },
  });
  if (!audited.ok) return audited;
  const stored = await opened.store.insert(CONTROL_DETAILS_TABLE, details);
  return stored.ok ? ok(details) : stored;
}
