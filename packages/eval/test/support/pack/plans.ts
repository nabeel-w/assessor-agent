/**
 * The invented system's plans and standards. Seeded on purpose: the system security plan claims
 * multi-factor authentication for everyone (the identity export shows an exclusion), cites a
 * section of the patch policy that does not exist, cites the acceptable use policy for a topic
 * it does not cover, and cites an incident response plan that was never supplied. The password
 * standard is past its review date and contradicts the access control policy.
 */
import { type DocSpec, section } from "./formats.ts";
import { PEOPLE, SYSTEM } from "./org.ts";

export const SYSTEM_SECURITY_PLAN: DocSpec = {
  path: "plans/system-security-plan.docx",
  kind: "plan",
  title: `${SYSTEM} System Security Plan`,
  documentId: "SSP-001",
  version: "1.3",
  approved: "2026-07-01",
  reviewDue: "2027-07-01",
  owner: PEOPLE.owner,
  sections: [
    section(
      "1",
      "System overview",
      `This system security plan describes the ${SYSTEM}, its boundary and the controls that protect it.`,
      `The ${SYSTEM} is a web application that QSS staff use to manage service requests from the public.`,
      "It runs on six web servers, ten application servers and six database servers in two data centres.",
    ),
    section(
      "2",
      "Authentication",
      "Multi-factor authentication is enforced for all users without exception.",
      "Administrators sign in through the jump hosts with a security key.",
    ),
    section(
      "3",
      "Privileged access",
      "Privileged accounts are not blocked from the internet by policy settings. Instead, administrators can only sign in to privileged accounts on the jump hosts, and the jump hosts have no route to the internet.",
    ),
    section(
      "4",
      "Application control",
      "Application control is enforced on all workstations.",
      "Application control on internet-facing servers is planned for the second quarter of 2027.",
    ),
    section(
      "5",
      "Patching",
      "Patching follows the Patch Management Policy (POL-004), section 3.2.",
      "Emergency patch steps are described in the Patch Management Policy (POL-004), section 7.1.",
    ),
    section(
      "6",
      "Removable media",
      "Removable media controls are described in the Acceptable Use Policy (POL-003), section 2.",
    ),
    section(
      "7",
      "Incident response",
      "Incidents are handled under the Incident Response Plan (IRP-001), section 2.",
    ),
    section("8", "Backups", "Backups are performed nightly and replicated to a second site."),
    section("9", "Logging", "Event logs from all servers are sent to the central log platform."),
  ],
};

export const CONTINUITY_PLAN: DocSpec = {
  path: "plans/business-continuity-plan.pdf",
  kind: "plan",
  title: "Business Continuity and Disaster Recovery Plan",
  documentId: "BCP-001",
  version: "1.0",
  approved: "2026-05-11",
  reviewDue: "2027-05-11",
  owner: PEOPLE.opsManager,
  sections: [
    section(
      "1",
      "Recovery objectives",
      "The case database must be recovered within 8 hours with no more than 24 hours of data lost.",
    ),
    section(
      "2",
      "Exercises",
      "The disaster recovery exercise in May 2026 restored the case database from backup to the second site in 3 hours and 40 minutes.",
    ),
    section(
      "3",
      "Contacts",
      "The IT Operations Manager leads recovery and keeps the call tree current.",
    ),
  ],
};

export const RISK_MANAGEMENT_PLAN: DocSpec = {
  path: "plans/security-risk-management-plan.md",
  kind: "plan",
  title: "Security Risk Management Plan",
  documentId: "SRMP-001",
  version: "1.1",
  approved: "2026-06-02",
  reviewDue: "2027-06-02",
  owner: PEOPLE.risk,
  sections: [
    section(
      "1",
      "Method",
      "Risks are rated by likelihood and consequence on a five-point scale and recorded in the risk register.",
    ),
    section(
      "2",
      "Accepted risks",
      "The System Owner accepted the risk of running internet-facing servers without application control until the second quarter of 2027.",
    ),
  ],
};

export const WINDOWS_STANDARD: DocSpec = {
  path: "standards/windows-hardening-standard.md",
  kind: "standard",
  title: "Windows Hardening Standard",
  documentId: "STD-001",
  version: "1.2",
  approved: "2026-02-16",
  reviewDue: "2027-02-16",
  owner: PEOPLE.seniorAdmin,
  sections: [
    section(
      "1",
      "Application control",
      "Application control is enforced in blocking mode on every workstation.",
    ),
    section("2", "Session lock", "The machine inactivity limit is set to 900 seconds."),
    section(
      "3",
      "Local administrators",
      "Local administrator accounts are disabled on workstations.",
    ),
  ],
};

export const LINUX_STANDARD: DocSpec = {
  path: "standards/linux-hardening-standard.md",
  kind: "standard",
  title: "Linux Hardening Standard",
  documentId: "STD-002",
  version: "1.0",
  approved: "2026-02-16",
  reviewDue: "2027-02-16",
  owner: PEOPLE.seniorAdmin,
  sections: [
    section("1", "Remote access", "Root login over SSH is disabled on every server."),
    section("2", "Passwords", "Passwords set on servers are at least 14 characters long."),
    section("3", "Logging", "Every server forwards its audit log to the central log platform."),
  ],
};

export const PASSWORD_STANDARD: DocSpec = {
  path: "standards/password-standard.pdf",
  kind: "standard",
  title: "Password Standard",
  documentId: "STD-003",
  version: "1.1",
  approved: "2024-12-01",
  reviewDue: "2025-12-01",
  owner: PEOPLE.seniorAdmin,
  sections: [
    section(
      "1",
      "Length and complexity",
      "Passwords must be at least 8 characters long and contain three character types.",
    ),
    section("2", "Lockout", "Accounts lock for 15 minutes after 5 failed sign-in attempts."),
  ],
};

export const PLANS_AND_STANDARDS: readonly DocSpec[] = [
  SYSTEM_SECURITY_PLAN,
  CONTINUITY_PLAN,
  RISK_MANAGEMENT_PLAN,
  WINDOWS_STANDARD,
  LINUX_STANDARD,
  PASSWORD_STANDARD,
];
