import { z } from "zod";
import { IsmId } from "#src/schemas/ism.ts";

/**
 * One row of the coverage, rescinded-control and revision check (FR-43, PRD task 4): a control
 * in scope for the assessment or listed in the client's annex, against the pinned ISM release.
 * Rows are client text, shown to the assessor and never logged.
 */

/**
 * Where a control stands: `covered` (in scope and listed), `not-covered` (in scope, not listed),
 * `listed-out-of-scope`, `unknown-control` (no bundled release has it), `rescinded-control` (an
 * earlier release has it, the pinned one does not), `not-applicable` (the pinned release does not
 * apply it to the engagement's classification) or `revision-changed` (the annex names another
 * revision than the pinned release).
 */
export const CoverageState = z.enum([
  "covered",
  "not-covered",
  "listed-out-of-scope",
  "unknown-control",
  "rescinded-control",
  "not-applicable",
  "revision-changed",
]);
export type CoverageState = z.infer<typeof CoverageState>;

export const ControlCoverageRow = z.strictObject({
  ismId: IsmId,
  inScope: z.boolean(),
  /** The control's id as the annex writes it, when listed. */
  listedAs: z.string().min(1).optional(),
  /** The annex file that lists it. */
  path: z.string().min(1).optional(),
  /** The control's topic in the pinned release. */
  topic: z.string().min(1).optional(),
  /** The control's revision in the pinned release. */
  revision: z.int().nonnegative().optional(),
  /** The revision the annex gives, when it has a revision column. */
  listedRevision: z.int().nonnegative().optional(),
  state: CoverageState,
});
export type ControlCoverageRow = z.infer<typeof ControlCoverageRow>;
