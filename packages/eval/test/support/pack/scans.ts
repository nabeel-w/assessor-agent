/**
 * Screenshots and scanned pages, drawn in the pixel font so none comes from a real screen or
 * scan. Without the OCR pack they ingest as "needs OCR"; with it, their text is read back.
 */
import { type DocSpec, type PackFile, scanFile } from "./formats.ts";
import { CONTINUITY_PLAN, SYSTEM_SECURITY_PLAN } from "./plans.ts";
import {
  ACCESS_CONTROL_POLICY,
  INFORMATION_SECURITY_POLICY,
  LOGGING_POLICY,
  PATCH_MANAGEMENT_POLICY,
} from "./policies.ts";

export const PRIVILEGED_INACTIVITY = "DISABLE PRIVILEGED ACCOUNTS AFTER 45 DAYS";
export const ADMIN_MFA = "REQUIRE MFA FOR ADMINISTRATORS";
export const APP_CONTROL_MODE = "MODE: ENFORCED (BLOCKING)";
export const JUMP_HOST_DENY = "JUMP HOSTS TO INTERNET: DENY";

const SCREENS: readonly [string, string, readonly string[]][] = [
  [
    "ca-policy-admin-mfa.png",
    "Screenshot of conditional access policy CA-01",
    ["CONDITIONAL ACCESS POLICY CA-01", ADMIN_MFA, "STATE: ON", "GRANT: PHISHING-RESISTANT MFA"],
  ],
  [
    "privileged-inactivity-setting.png",
    "Screenshot of the privileged account inactivity setting",
    ["IDENTITY AUTOMATION", PRIVILEGED_INACTIVITY, "STATUS: ENABLED", "LAST RUN: 2026-11-24 02:00"],
  ],
  [
    "screen-lock-policy.png",
    "Screenshot of the workstation screen lock setting",
    ["GROUP POLICY: WORKSTATION BASELINE", "MACHINE INACTIVITY LIMIT: 900 SECONDS"],
  ],
  [
    "application-control-console.png",
    "Screenshot of the application control console",
    ["APPLICATION CONTROL", APP_CONTROL_MODE, "DEVICES: 20 OF 20 WORKSTATIONS"],
  ],
  [
    "backup-console.png",
    "Screenshot of the backup console",
    [
      "BACKUP CONSOLE 2026-11-29",
      "JOB NIGHTLY-DB: SUCCESS",
      "JOB NIGHTLY-APP: SUCCESS",
      "JOB NIGHTLY-WEB: SUCCESS",
    ],
  ],
  [
    "jump-host-outbound-rule.png",
    "Screenshot of the jump host outbound firewall rule",
    ["INTERNAL FIREWALL RULE R012", JUMP_HOST_DENY],
  ],
  [
    "log-platform-sources.png",
    "Screenshot of the log platform source list",
    ["CENTRAL LOG PLATFORM", "SOURCES REPORTING: 46 OF 46"],
  ],
  [
    "mfa-registration-report.png",
    "Screenshot of the MFA registration report",
    ["MFA REGISTRATION REPORT", "USERS REGISTERED: 30 OF 30"],
  ],
  [
    "patch-dashboard-2026-10.png",
    "Screenshot of the patch dashboard",
    ["PATCH DASHBOARD 2026-10", "WEB SERVERS: 6 OF 6 CURRENT", "WORKSTATIONS: 19 OF 20 CURRENT"],
  ],
  [
    "network-zones-whiteboard.png",
    "Photo of the network zone whiteboard",
    ["NETWORK ZONES", "INTERNET - DMZ (WEB) - APP - DATA", "ADMIN ZONE: JUMP-01, JUMP-02"],
  ],
  [
    "visitor-log-2026-11-03.tif",
    "Scanned visitor log page, 3 November 2026",
    [
      "DATA CENTRE VISITOR LOG 2026-11-03",
      "CONTRACTOR - DATA CENTRE EXAMPLE - 09:10 TO 11:45",
      "ESCORTED BY: J. FAIRWEATHER",
    ],
  ],
  [
    "visitor-log-2026-11-17.tif",
    "Scanned visitor log page, 17 November 2026",
    [
      "DATA CENTRE VISITOR LOG 2026-11-17",
      "CONTRACTOR - SHRED EXAMPLE - 14:00 TO 14:40",
      "ESCORTED BY: C. LINDQVIST",
    ],
  ],
  [
    "destruction-certificate-2026-06.tif",
    "Scanned media destruction certificate",
    ["CERTIFICATE OF DESTRUCTION", "24 HARD DRIVES DESTROYED", "DATE: 2026-06-10", "SHRED EXAMPLE"],
  ],
  [
    "dr-exercise-signoff.png",
    "Scanned disaster recovery exercise sign-off",
    ["DR EXERCISE 2026-05 SIGN-OFF", "RESULT: PASS", "SIGNED: S. OKONKWO-VALE"],
  ],
];

const initials = (name: string) => {
  const [first, ...rest] = name.split(" ");
  return `${first?.[0]}. ${rest.join(" ")}`.toUpperCase();
};

/** A scanned, signed approval page for an approved document. */
function approvalPage(doc: DocSpec, extension: "png" | "tif"): PackFile {
  const id = doc.documentId ?? "";
  return scanFile(
    {
      path: `scans/approvals/${id.toLowerCase()}-approval-page.${extension}`,
      kind: "scan",
      title: `Signed approval page for ${id}`,
    },
    [
      "APPROVAL PAGE",
      `${doc.title.toUpperCase()} ${id} V${doc.version}`,
      `APPROVED BY: ${initials(doc.owner.name)}`,
      `DATE: ${doc.approved}`,
    ],
  );
}

const APPROVED: readonly [DocSpec, "png" | "tif"][] = [
  [INFORMATION_SECURITY_POLICY, "png"],
  [ACCESS_CONTROL_POLICY, "png"],
  [PATCH_MANAGEMENT_POLICY, "tif"],
  [LOGGING_POLICY, "png"],
  [SYSTEM_SECURITY_PLAN, "tif"],
  [CONTINUITY_PLAN, "png"],
];

export const scanPath = (name: string) => `scans/${name}`;

export const SCAN_FILES: readonly PackFile[] = [
  ...SCREENS.map(([name, title, lines]) =>
    scanFile({ path: scanPath(name), kind: "scan", title }, lines),
  ),
  ...APPROVED.map(([doc, extension]) => approvalPage(doc, extension)),
];
