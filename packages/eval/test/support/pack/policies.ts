/**
 * The invented organisation's policies. Seeded on purpose: the access control policy and the
 * cryptography policy are past their review date, the backup policy is an unapproved draft, the
 * access control policy's password length contradicts the password standard, and the logging
 * policy's retention contradicts the log platform's settings.
 */
import { type DocSpec, section } from "./formats.ts";
import { ORG, PEOPLE, SYSTEM } from "./org.ts";

export const INFORMATION_SECURITY_POLICY: DocSpec = {
  path: "policies/information-security-policy.docx",
  kind: "policy",
  title: "Information Security Policy",
  documentId: "POL-001",
  version: "3.2",
  approved: "2026-03-02",
  reviewDue: "2027-03-02",
  owner: PEOPLE.ciso,
  sections: [
    section(
      "1",
      "Purpose",
      `This policy sets the direction for protecting the information and systems of ${ORG}.`,
    ),
    section(
      "2",
      "Scope",
      `It applies to all staff, contractors and systems, including the ${SYSTEM}.`,
    ),
    section(
      "3",
      "Roles",
      "The Chief Information Security Officer is accountable for the cyber security program and reports to the executive committee every quarter.",
      "The System Owner accepts the residual risk of the system they own.",
    ),
    section(
      "4",
      "Supporting documents",
      "Access control requirements are set out in the Access Control Policy (POL-002).",
      "Patch timeframes are set out in the Patch Management Policy (POL-004).",
      "Event logging requirements are set out in the Logging and Monitoring Policy (POL-006).",
    ),
    section(
      "5",
      "Incident reporting",
      "All cyber security incidents are reported to the Chief Information Security Officer as soon as possible after they are detected.",
    ),
    section(
      "6",
      "Training",
      "All staff complete cyber security awareness training when they start and every year after that.",
    ),
    section(
      "7",
      "Compliance",
      "Breaches of this policy are handled under the staff code of conduct.",
    ),
  ],
};

export const ACCESS_CONTROL_POLICY: DocSpec = {
  path: "policies/access-control-policy.docx",
  kind: "policy",
  title: "Access Control Policy",
  documentId: "POL-002",
  version: "2.0",
  approved: "2024-06-10",
  reviewDue: "2025-06-10",
  owner: PEOPLE.ciso,
  sections: [
    section(
      "1",
      "Purpose",
      "This policy sets out how access to QSS systems is granted, reviewed and removed.",
    ),
    section(
      "2",
      "Account management",
      "Accounts are created only after a request approved by the user's manager.",
      "Shared accounts are not permitted except for documented break-glass accounts.",
    ),
    section("3", "Passwords", "Passwords for all accounts are at least 14 characters long."),
    section(
      "4",
      "Multi-factor authentication",
      `Multi-factor authentication is required for all users of the ${SYSTEM}.`,
      "Privileged users authenticate with a phishing-resistant security key.",
    ),
    section(
      "5",
      "Privileged access",
      "Requests for privileged access are approved by the System Owner before access is granted.",
      "Privileged accounts are revalidated every twelve months.",
      "Privileged accounts that have not been used for 45 days are disabled automatically.",
    ),
    section("6", "Leavers", "Access is removed on the day a staff member leaves."),
    section(
      "7",
      "Inactive accounts",
      "Standard user accounts that have not been used for 45 days are disabled automatically.",
    ),
    section(
      "8",
      "Session lock",
      "Workstations and servers lock the session after 15 minutes without user input.",
    ),
  ],
};

export const ACCEPTABLE_USE_POLICY: DocSpec = {
  path: "policies/acceptable-use-policy.pdf",
  kind: "policy",
  title: "Acceptable Use Policy",
  documentId: "POL-003",
  version: "1.4",
  approved: "2025-09-15",
  reviewDue: "2027-09-15",
  owner: PEOPLE.hr,
  sections: [
    section("1", "Purpose", "This policy describes how staff may use QSS equipment and services."),
    section(
      "2",
      "Internet and email use",
      "Staff use the internet and email for work purposes and limited personal use.",
      "Staff must not use QSS email to send work documents to personal accounts.",
    ),
    section(
      "3",
      "Equipment",
      "Laptops are issued with full disk encryption and must be locked when left unattended.",
    ),
    section("4", "Monitoring", "QSS monitors the use of its systems for security purposes."),
  ],
};

export const PATCH_MANAGEMENT_POLICY: DocSpec = {
  path: "policies/patch-management-policy.md",
  kind: "policy",
  title: "Patch Management Policy",
  documentId: "POL-004",
  version: "2.1",
  approved: "2026-04-20",
  reviewDue: "2027-04-20",
  owner: PEOPLE.opsManager,
  sections: [
    section("1", "Purpose", "This policy sets the timeframes for applying security patches."),
    section("2", "Scope", "It covers every server, workstation and network device QSS manages."),
    section(
      "3.1",
      "Assessment",
      "Security patches are assessed within one business day of release.",
    ),
    section(
      "3.2",
      "Internet-facing services",
      "Patches for vulnerabilities in internet-facing services are applied within two weeks of release, or within 48 hours when a working exploit exists.",
    ),
    section(
      "3.3",
      "Other systems",
      "Patches for workstations and internal servers are applied within one month of release.",
    ),
    section(
      "4",
      "Exceptions",
      "Exceptions are recorded in the risk register and approved by the System Owner.",
    ),
    section(
      "5",
      "Reporting",
      "Patch compliance is reported to the security committee every month.",
    ),
  ],
};

export const BACKUP_POLICY: DocSpec = {
  path: "policies/backup-policy.docx",
  kind: "policy",
  title: "Backup Policy",
  documentId: "POL-005",
  version: "0.3",
  draft: true,
  owner: PEOPLE.opsManager,
  sections: [
    section(
      "1",
      "Backups",
      "Backups of data, applications and settings are performed daily and kept for 90 days.",
    ),
    section(
      "2",
      "Restoration testing",
      "Restoration from backup is tested at least once a year as part of a disaster recovery exercise.",
    ),
    section("3", "Open questions", "Retention for the archive tier is still to be agreed."),
  ],
};

export const LOGGING_POLICY: DocSpec = {
  path: "policies/logging-and-monitoring-policy.pdf",
  kind: "policy",
  title: "Logging and Monitoring Policy",
  documentId: "POL-006",
  version: "1.2",
  approved: "2025-11-03",
  reviewDue: "2027-11-03",
  owner: PEOPLE.ciso,
  sections: [
    section(
      "1",
      "Purpose",
      "This policy sets out which events are logged, how logs are protected and how long they are kept.",
    ),
    section(
      "2",
      "Events logged",
      "Servers log successful and failed sign-ins, privilege changes and changes to security settings.",
    ),
    section("3", "Retention", "Event logs are retained for at least seven years."),
    section(
      "4",
      "Review",
      "Security analysts review alerts from the central log platform every business day.",
    ),
  ],
};

export const CRYPTOGRAPHY_POLICY: DocSpec = {
  path: "policies/cryptography-policy.md",
  kind: "policy",
  title: "Cryptography Policy",
  documentId: "POL-007",
  version: "1.0",
  approved: "2023-02-01",
  reviewDue: "2024-02-01",
  owner: PEOPLE.seniorAdmin,
  sections: [
    section(
      "1",
      "Data in transit",
      `Data in transit between users and the ${SYSTEM} is protected with TLS 1.2 or later.`,
    ),
    section("2", "Data at rest", "Databases and backups are encrypted at rest."),
    section("3", "Keys", "Encryption keys are rotated every two years."),
  ],
};

export const MEDIA_SANITISATION_POLICY: DocSpec = {
  path: "policies/media-sanitisation-policy.docx",
  kind: "policy",
  title: "Media Sanitisation Policy",
  documentId: "POL-008",
  version: "1.1",
  approved: "2025-12-08",
  reviewDue: "2026-12-08",
  owner: PEOPLE.opsManager,
  sections: [
    section(
      "1",
      "Purpose",
      "This policy covers how storage media is cleaned before reuse or disposal.",
    ),
    section(
      "2",
      "Disposal",
      "Hard drives are destroyed by an approved contractor, who returns a destruction certificate.",
    ),
  ],
};

export const PERSONNEL_SECURITY_POLICY: DocSpec = {
  path: "policies/personnel-security-policy.pdf",
  kind: "policy",
  title: "Personnel Security Policy",
  documentId: "POL-009",
  version: "2.0",
  approved: "2026-01-19",
  reviewDue: "2027-01-19",
  owner: PEOPLE.hr,
  sections: [
    section(
      "1",
      "Pre-employment checks",
      "Identity and employment history are checked before a staff member starts.",
    ),
    section(
      "2",
      "Departures",
      "The People and Culture team tells the service desk about every departure at least one day ahead.",
    ),
  ],
};

export const POLICIES: readonly DocSpec[] = [
  INFORMATION_SECURITY_POLICY,
  ACCESS_CONTROL_POLICY,
  ACCEPTABLE_USE_POLICY,
  PATCH_MANAGEMENT_POLICY,
  BACKUP_POLICY,
  LOGGING_POLICY,
  CRYPTOGRAPHY_POLICY,
  MEDIA_SANITISATION_POLICY,
  PERSONNEL_SECURITY_POLICY,
];
