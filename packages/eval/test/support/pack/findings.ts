/**
 * The rule findings an assessor expects from the pack (FR-40 to FR-49), one per seeded issue.
 */
import type { RuleFindingLabel } from "@aa/core";
import { DUPLICATES } from "./pack.ts";
import { PASSWORD_STANDARD, SYSTEM_SECURITY_PLAN } from "./plans.ts";
import {
  ACCEPTABLE_USE_POLICY,
  ACCESS_CONTROL_POLICY,
  BACKUP_POLICY,
  CRYPTOGRAPHY_POLICY,
  PATCH_MANAGEMENT_POLICY,
} from "./policies.ts";
import { procedurePath } from "./procedures.ts";
import { lineOf, quote } from "./quotes.ts";
import { ANNEX_PATH, COPIED_JUSTIFICATION, EXPIRED_CERTIFICATE } from "./sheets.ts";
import {
  CALLER_DETAILS,
  incidentId,
  PASTED_SECRET,
  PERSONAL_INCIDENT,
  SECRET_INCIDENT,
  ticketPath,
} from "./tickets.ts";

type Finding = RuleFindingLabel;

const register: Finding[] = [
  ...DUPLICATES.map(
    ([original, copy]): Finding => ({
      ruleId: "FR-40",
      kind: "duplicate",
      subject: copy,
      paths: [original, copy],
      quotes: [],
      detail: "A byte-for-byte copy of another file in the pack, uploaded under a second name.",
    }),
  ),
  ...[BACKUP_POLICY.path, procedurePath("vendor-remote-access")].map(
    (path): Finding => ({
      ruleId: "FR-40",
      kind: "draft",
      subject: path,
      paths: [path],
      quotes: [quote(path, "Status: DRAFT - not approved")],
      detail: "The document is marked as a draft and has no approval date.",
    }),
  ),
];

const OVERDUE: readonly { path: string; documentId: string }[] = [
  { path: ACCESS_CONTROL_POLICY.path, documentId: "POL-002" },
  { path: CRYPTOGRAPHY_POLICY.path, documentId: "POL-007" },
  { path: PASSWORD_STANDARD.path, documentId: "STD-003" },
  { path: procedurePath("vulnerability-scanning"), documentId: "PRO-006" },
];

const currency: Finding[] = [
  {
    ruleId: "FR-41",
    kind: "missing-document",
    subject: "IRP-001",
    paths: [],
    quotes: [],
    detail: "The expected-documents list asks for an incident response plan; none was supplied.",
  },
  ...OVERDUE.map(
    ({ path, documentId }): Finding => ({
      ruleId: "FR-41",
      kind: "review-overdue",
      subject: documentId,
      paths: [path],
      quotes: [lineOf(path, "Next review due:")],
      detail: "The next review date is before the assessment date.",
    }),
  ),
  {
    ruleId: "FR-41",
    kind: "certificate-expired",
    subject: EXPIRED_CERTIFICATE,
    paths: ["registers/certificate-inventory.csv"],
    quotes: [quote("registers/certificate-inventory.csv", EXPIRED_CERTIFICATE)],
    detail: "The certificate expired on 2026-10-14, before the assessment date.",
  },
];

/** Control ids the annex writes in another form, with the form it should normalise to. */
const MALFORMED_IDS: readonly [string, string][] = [
  ["ism-0974", "ISM-0974"],
  ["ISM 1173", "ISM-1173"],
  ["1546", "ISM-1546"],
];

const annex = (
  kind: Finding["kind"],
  ruleId: Finding["ruleId"],
  subject: string,
  text: string | undefined,
  detail: string,
): Finding => ({
  ruleId,
  kind,
  subject,
  paths: [ANNEX_PATH],
  quotes: text === undefined ? [] : [quote(ANNEX_PATH, text)],
  detail,
});

const annexFindings: Finding[] = [
  ...MALFORMED_IDS.map(([written, id]) =>
    annex("id-normalised", "FR-42", id, written, `Written as "${written}"; normalises to ${id}.`),
  ),
  ...["ISM-0252", "ISM-1175", "ISM-1647"].map((id) =>
    annex(
      "not-covered",
      "FR-43",
      id,
      undefined,
      "In scope for the assessment but absent from the client's annex.",
    ),
  ),
  annex("unknown-control", "FR-43", "ISM-9999", "ISM-9999", "The ISM has no control with this id."),
  annex(
    "no-justification",
    "FR-48",
    "ISM-1515",
    undefined,
    "The row claims Effective with an empty justification.",
  ),
  annex(
    "effective-on-poor-evidence",
    "FR-48",
    "ISM-1648",
    "Poor",
    "The row claims Effective resting only on Poor evidence.",
  ),
  annex(
    "inconsistent-term",
    "FR-48",
    "ISM-0580",
    "Compliant",
    "Compliant is not an outcome in the assessment framework.",
  ),
  annex(
    "inconsistent-term",
    "FR-48",
    "ISM-1511",
    "Implemented",
    "Implemented is not an outcome in the assessment framework.",
  ),
  annex(
    "copied-justification",
    "FR-48",
    "ISM-1648",
    COPIED_JUSTIFICATION,
    "The same justification is copied from the ISM-1404 row.",
  ),
  ...MALFORMED_IDS.map(([written, id]) =>
    annex("malformed-id", "FR-48", id, written, `"${written}" is not a well-formed control id.`),
  ),
];

const ssp = SYSTEM_SECURITY_PLAN.path;

const references: Finding[] = [
  {
    ruleId: "FR-44",
    kind: "reference-missing",
    subject: "POL-004 section 7.1",
    paths: [ssp, PATCH_MANAGEMENT_POLICY.path],
    quotes: [
      quote(
        ssp,
        "Emergency patch steps are described in the Patch Management Policy (POL-004), section 7.1.",
      ),
    ],
    detail: "The patch management policy has no section 7.1.",
  },
  {
    ruleId: "FR-44",
    kind: "reference-missing",
    subject: "IRP-001 section 2",
    paths: [ssp],
    quotes: [
      quote(ssp, "Incidents are handled under the Incident Response Plan (IRP-001), section 2."),
    ],
    detail: "The incident response plan the system security plan cites was not supplied.",
  },
  {
    ruleId: "FR-44",
    kind: "reference-unsupported",
    subject: "POL-003 section 2",
    paths: [ssp, ACCEPTABLE_USE_POLICY.path],
    quotes: [
      quote(
        ssp,
        "Removable media controls are described in the Acceptable Use Policy (POL-003), section 2.",
      ),
      quote(
        ACCEPTABLE_USE_POLICY.path,
        "Staff use the internet and email for work purposes and limited personal use.",
      ),
    ],
    detail:
      "Section 2 of the acceptable use policy covers internet and email use, not removable media.",
  },
];

const redaction: Finding[] = [
  {
    ruleId: "FR-49",
    kind: "secret",
    subject: incidentId(SECRET_INCIDENT),
    paths: [ticketPath("incidents", incidentId(SECRET_INCIDENT))],
    quotes: [quote(ticketPath("incidents", incidentId(SECRET_INCIDENT)), PASTED_SECRET)],
    detail: "An account password was pasted into the ticket.",
  },
  {
    ruleId: "FR-49",
    kind: "personal-information",
    subject: incidentId(PERSONAL_INCIDENT),
    paths: [ticketPath("incidents", incidentId(PERSONAL_INCIDENT))],
    quotes: [quote(ticketPath("incidents", incidentId(PERSONAL_INCIDENT)), CALLER_DETAILS)],
    detail: "A caller's personal mobile number and home address were recorded.",
  },
];

export const FINDINGS: readonly Finding[] = [
  ...register,
  ...currency,
  ...annexFindings,
  ...references,
  ...redaction,
];
