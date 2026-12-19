import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { ControlDetailsId } from "#src/ids.ts";
import { AssessorName, newestPerControl } from "#src/schemas/decision.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { MemoryText } from "#src/schemas/memory.ts";
import { IsoInstant, oneLineText, PlainDate } from "#src/schemas/records.ts";

/**
 * What an assessor records about a control besides its outcome (#172, #173; IRAP Common
 * Assessment Framework v1.0): how it is implemented, who is responsible for it, how it was
 * assessed, and for the report's control overview (ASD's template, section 7.8) the reason a
 * control is not implemented by business decision, or the remediation recommended and when it is
 * expected. Only the assessor sets these, on the review screen (principle P4); the model never
 * does. Records are only added, and the newest per control counts, as for decisions. Every field
 * but the id is sealed: these are the assessor's words about the client's system.
 */

/** Who is responsible for a control: the organisation, an external provider, or both. */
export const Responsibility = z.enum(["Organisation", "Provider", "Shared"]);
export type Responsibility = z.infer<typeof Responsibility>;

/** How a control was assessed, in the framework's terms; more than one may apply. */
export const AssessmentMethod = z.enum(["Examine", "Interview", "Test"]);
export type AssessmentMethod = z.infer<typeof AssessmentMethod>;

/** An external provider's name, as the assessor typed it. */
export const ProviderName = oneLineText(200);

/** The fields of a details record the assessor can set, by name: what the audit entry lists. */
export const ControlDetailsField = z.enum([
  "implementation",
  "responsibility",
  "provider",
  "methods",
  "businessDecision",
  "remediation",
  "remediationDue",
]);
export type ControlDetailsField = z.infer<typeof ControlDetailsField>;

const NAMES_A_PROVIDER: readonly Responsibility[] = ["Provider", "Shared"];

/**
 * One details record. `provider` names the external provider, and only when the responsibility
 * is a provider's or shared. `businessDecision` is the operational requirements rationale and
 * mitigating factors of a control not implemented by business decision; `remediation` and
 * `remediationDue` are the recommended remediation and its expected date.
 */
export const ControlDetails = z
  .strictObject({
    id: plaintextAtRest(ControlDetailsId),
    ismId: IsmId,
    implementation: MemoryText.optional(),
    responsibility: Responsibility.optional(),
    provider: ProviderName.optional(),
    methods: z.array(AssessmentMethod).max(AssessmentMethod.options.length),
    businessDecision: MemoryText.optional(),
    remediation: MemoryText.optional(),
    remediationDue: PlainDate.optional(),
    assessor: AssessorName,
    at: IsoInstant,
  })
  .refine((d) => new Set(d.methods).size === d.methods.length, "each method once")
  .refine(
    (d) =>
      d.provider === undefined || NAMES_A_PROVIDER.includes(d.responsibility ?? "Organisation"),
    "a provider is named only when a provider is responsible, alone or shared",
  );
export type ControlDetails = z.infer<typeof ControlDetails>;

/** The fields a record sets, in `ControlDetailsField` order: what `control.details_recorded` lists. */
export const detailsFieldsSet = (details: ControlDetails): ControlDetailsField[] =>
  ControlDetailsField.options.filter((field) =>
    field === "methods" ? details.methods.length > 0 : details[field] !== undefined,
  );

/** Each control's current details record, sorted by ISM id (the newest counts). */
export const currentDetails = (records: readonly ControlDetails[]): ControlDetails[] =>
  newestPerControl(records);
