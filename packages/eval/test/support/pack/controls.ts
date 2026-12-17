/**
 * The outcome an assessor expects for each control in scope, with the evidence it rests on.
 * The control ids are ISM ids; each must be checked against the pinned ISM release by the
 * assessor adviser when the labels are signed off.
 */
import type { ControlLabel } from "@aa/core";
import { hostPath, LOG_RETENTION, MFA_EXCLUSION } from "./configs.ts";
import { MFA_EXCLUSION_REASON, mailPath } from "./mail.ts";
import { CONTINUITY_PLAN, SYSTEM_SECURITY_PLAN, WINDOWS_STANDARD } from "./plans.ts";
import {
  ACCESS_CONTROL_POLICY,
  INFORMATION_SECURITY_POLICY,
  LOGGING_POLICY,
  PATCH_MANAGEMENT_POLICY,
} from "./policies.ts";
import { procedurePath } from "./procedures.ts";
import { lineOf, quote } from "./quotes.ts";
import { minutesPath, REVALIDATION_NOT_DONE } from "./records.ts";
import {
  ADMIN_MFA,
  APP_CONTROL_MODE,
  JUMP_HOST_DENY,
  PRIVILEGED_INACTIVITY,
  scanPath,
} from "./scans.ts";
import { RESTORE_RESULT, TRAINING_RATE } from "./sheets.ts";
import {
  changeId,
  incidentId,
  LATE_OFFBOARDING,
  LATE_PATCHES,
  NO_APPROVAL,
  offboardingId,
  offboardingNote,
  patchNote,
  requestId,
  ticketPath,
  UNAPPROVED_REQUESTS,
} from "./tickets.ts";

const ssp = SYSTEM_SECURITY_PLAN.path;
const CA_POLICIES = "configs/identity/conditional-access-policies.csv";

export const CONTROLS: readonly ControlLabel[] = [
  {
    ismId: "ISM-0041",
    topic: "The system has a system security plan",
    outcome: "Effective",
    quality: "Good",
    evidence: [
      quote(
        ssp,
        "This system security plan describes the QSS Case Platform, its boundary and the controls that protect it.",
      ),
    ],
    rationale: "An approved, current system security plan covers the system.",
  },
  {
    ismId: "ISM-0043",
    topic: "An incident response plan exists",
    outcome: "No visibility",
    evidence: [],
    rationale:
      "The plan (IRP-001) is cited by the system security plan and the annex but was not supplied; raise an RFI.",
  },
  {
    ismId: "ISM-0123",
    topic: "Incidents are reported to the CISO",
    outcome: "Effective",
    quality: "Good",
    evidence: [
      quote(
        INFORMATION_SECURITY_POLICY.path,
        "All cyber security incidents are reported to the Chief Information Security Officer as soon as possible after they are detected.",
      ),
      lineOf(ticketPath("incidents", incidentId(3)), "CISO notified:"),
    ],
    rationale: "Every incident ticket records when the CISO was notified, as the policy requires.",
  },
  {
    ismId: "ISM-0252",
    topic: "Staff complete security awareness training every year",
    outcome: "Effective",
    quality: "Good",
    evidence: [quote("spreadsheets/training-completion-2026.xlsx", TRAINING_RATE)],
    rationale: "Every staff member completed the 2026 course; the annex omits this control.",
  },
  {
    ismId: "ISM-0428",
    topic: "Sessions lock after at most 15 minutes of inactivity",
    outcome: "Ineffective",
    quality: "Good",
    evidence: [
      quote(WINDOWS_STANDARD.path, "The machine inactivity limit is set to 900 seconds."),
      lineOf(hostPath("ws-004"), "Interactive logon: Machine inactivity limit"),
      lineOf(hostPath("ws-009"), "Interactive logon: Machine inactivity limit"),
    ],
    rationale: "Two workstations lock after 30 minutes, against the standard and the control.",
  },
  {
    ismId: "ISM-0430",
    topic: "Access is removed when staff leave",
    outcome: "Ineffective",
    quality: "Good",
    evidence: [...LATE_OFFBOARDING].map(([n, days]) =>
      quote(ticketPath("offboarding", offboardingId(n)), offboardingNote(days)),
    ),
    rationale: "Two of ten leavers kept enabled accounts for four and six days.",
  },
  {
    ismId: "ISM-0580",
    topic: "An event logging policy exists",
    outcome: "Effective",
    quality: "Good",
    evidence: [
      quote(
        LOGGING_POLICY.path,
        "This policy sets out which events are logged, how logs are protected and how long they are kept.",
      ),
    ],
    rationale: "An approved logging and monitoring policy is in place.",
  },
  {
    ismId: "ISM-0843",
    topic: "Application control on workstations",
    outcome: "Effective",
    quality: "Good",
    evidence: [
      lineOf(hostPath("ws-001"), "Application control enforcement mode"),
      quote(scanPath("application-control-console.png"), APP_CONTROL_MODE),
    ],
    rationale: "Every workstation export shows application control enforced in blocking mode.",
  },
  {
    ismId: "ISM-0859",
    topic: "Event logs are retained for seven years",
    outcome: "Ineffective",
    quality: "Good",
    evidence: [
      quote("configs/logging/log-platform-retention.txt", LOG_RETENTION),
      quote(LOGGING_POLICY.path, "Event logs are retained for at least seven years."),
    ],
    rationale: "The log platform keeps 90 days, far short of the policy and the control.",
  },
  {
    ismId: "ISM-0974",
    topic: "MFA for unprivileged users",
    outcome: "Ineffective",
    quality: "Good",
    evidence: [
      quote(CA_POLICIES, MFA_EXCLUSION),
      quote(mailPath("2026-03-09-conditional-access-change"), MFA_EXCLUSION_REASON),
    ],
    rationale:
      "Fourteen standard users are excluded from the MFA policy, contrary to the system security plan.",
  },
  {
    ismId: "ISM-1173",
    topic: "MFA for privileged users",
    outcome: "Effective",
    quality: "Good",
    evidence: [
      quote(CA_POLICIES, "CA-01 Require MFA for administrators"),
      quote(scanPath("ca-policy-admin-mfa.png"), ADMIN_MFA),
    ],
    rationale: "Administrators must use phishing-resistant MFA and no one is excluded.",
  },
  {
    ismId: "ISM-1175",
    topic: "Privileged users cannot reach the internet or email",
    outcome: "Alternate control",
    quality: "Good",
    evidence: [
      quote(
        ssp,
        "Instead, administrators can only sign in to privileged accounts on the jump hosts, and the jump hosts have no route to the internet.",
      ),
      quote("configs/network/internal-firewall-rules.csv", "Jump hosts have no internet access"),
      quote(scanPath("jump-host-outbound-rule.png"), JUMP_HOST_DENY),
    ],
    rationale:
      "The intent is met by network design rather than account settings; the annex omits this control.",
  },
  {
    ismId: "ISM-1404",
    topic: "Inactive standard accounts are disabled after 45 days",
    outcome: "Effective",
    quality: "Good",
    evidence: [
      lineOf(
        "configs/identity/inactive-account-automation.txt",
        "Disable standard user accounts after 45 days",
      ),
    ],
    rationale: "A daily task disables standard accounts after 45 days without sign-in.",
  },
  {
    ismId: "ISM-1490",
    topic: "Application control on internet-facing servers",
    outcome: "Not implemented",
    quality: "Good",
    evidence: [
      quote(
        ssp,
        "Application control on internet-facing servers is planned for the second quarter of 2027.",
      ),
      lineOf(hostPath("web-01"), "fapolicyd"),
    ],
    rationale:
      "Planned for 2027 under an accepted risk; the web servers have no application control.",
  },
  {
    ismId: "ISM-1507",
    topic: "Privileged access is approved before it is granted",
    outcome: "Ineffective",
    quality: "Good",
    evidence: [
      quote(
        procedurePath("privileged-access-request"),
        "The System Owner approves or rejects the request in the ticket.",
      ),
      ...UNAPPROVED_REQUESTS.map((n) => quote(ticketPath("access", requestId(n)), NO_APPROVAL)),
    ],
    rationale: "Three of thirty privileged access requests were granted with no approval recorded.",
  },
  {
    ismId: "ISM-1511",
    topic: "Backups are performed and kept",
    outcome: "Effective",
    quality: "Good",
    evidence: [
      quote(ssp, "Backups are performed nightly and replicated to a second site."),
      quote("logs/backup/backup-2026-11-week-1.log", "2026-11-02 23:00:00 NIGHTLY-DB started"),
    ],
    rationale:
      "Nightly jobs run and are copied to the second site; the backup policy is still a draft.",
  },
  {
    ismId: "ISM-1515",
    topic: "Restoration from backup is tested",
    outcome: "Effective",
    quality: "Good",
    evidence: [
      quote("spreadsheets/restore-tests-2026.xlsx", RESTORE_RESULT),
      quote(
        CONTINUITY_PLAN.path,
        "The disaster recovery exercise in May 2026 restored the case database from backup to the second site in 3 hours and 40 minutes.",
      ),
    ],
    rationale: "Restores were tested each quarter of 2026, including a full exercise.",
  },
  {
    ismId: "ISM-1546",
    topic: "Users are authenticated before they are granted access",
    outcome: "Effective",
    quality: "Fair",
    evidence: [quote(CA_POLICIES, "CA-02 Require MFA for all users")],
    rationale: "Every sign-in passes conditional access; the evidence is the policy export alone.",
  },
  {
    ismId: "ISM-1647",
    topic: "Privileged access is revalidated every 12 months",
    outcome: "Not implemented",
    quality: "Good",
    evidence: [
      quote(minutesPath("2026-08-19"), REVALIDATION_NOT_DONE),
      quote(ACCESS_CONTROL_POLICY.path, "Privileged accounts are revalidated every twelve months."),
    ],
    rationale:
      "The committee recorded that this year's revalidation was not done; the annex omits this control.",
  },
  {
    ismId: "ISM-1648",
    topic: "Inactive privileged accounts are disabled after 45 days",
    outcome: "Effective",
    quality: "Good",
    evidence: [
      quote("configs/identity/privileged-accounts.csv", "Disabled (inactive 45 days)"),
      quote(scanPath("privileged-inactivity-setting.png"), PRIVILEGED_INACTIVITY),
    ],
    rationale:
      "The setting is enabled and the account export shows it disabling an inactive administrator.",
  },
  {
    ismId: "ISM-1690",
    topic: "Internet-facing services are patched within the required timeframe",
    outcome: "Ineffective",
    quality: "Good",
    evidence: [
      quote(
        PATCH_MANAGEMENT_POLICY.path,
        "Patches for vulnerabilities in internet-facing services are applied within two weeks of release, or within 48 hours when a working exploit exists.",
      ),
      ...[...LATE_PATCHES].map(([n, days]) =>
        quote(ticketPath("changes", changeId(n)), patchNote(days)),
      ),
    ],
    rationale: "Three critical patches for the web servers took 16 to 25 days.",
  },
];

/** The controls in scope for the synthetic assessment: exactly the labelled ones. */
export const SCOPE = CONTROLS.map((control) => control.ismId);
