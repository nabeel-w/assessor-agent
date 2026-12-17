/**
 * Configuration exports: one settings export per host, and the identity, network, logging and
 * backup exports. Seeded on purpose: two workstations lock after 30 minutes, one server allows
 * root login over SSH, the domain password length is 8, the multi-factor policy excludes a
 * group, and the log platform keeps 90 days.
 */
import { type Cell, csvFile, type PackFile, textFile } from "./formats.ts";
import { BANNER, emailOf, internalIp, pad, publicIp, STAFF } from "./org.ts";

const EXPORTED = "2026-11-02";

interface Host {
  readonly name: string;
  readonly role: string;
  readonly address: string;
  readonly os: "linux" | "windows";
}

const range = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

export const HOSTS: readonly Host[] = [
  ...range(6).map((i) => ({
    name: `web-${pad(i, 2)}`,
    role: "Internet-facing web server",
    address: publicIp(10 + i),
    os: "linux" as const,
  })),
  ...range(10).map((i) => ({
    name: `app-${pad(i, 2)}`,
    role: "Application server",
    address: internalIp(20 + i),
    os: "linux" as const,
  })),
  ...range(6).map((i) => ({
    name: `db-${pad(i, 2)}`,
    role: "Database server",
    address: internalIp(40 + i),
    os: "linux" as const,
  })),
  ...range(2).map((i) => ({
    name: `jump-${pad(i, 2)}`,
    role: "Administration jump host",
    address: internalIp(60 + i),
    os: "windows" as const,
  })),
  ...range(2).map((i) => ({
    name: `dc-${pad(i, 2)}`,
    role: "Domain controller",
    address: internalIp(70 + i),
    os: "windows" as const,
  })),
  ...range(20).map((i) => ({
    name: `ws-${pad(i, 3)}`,
    role: "Staff workstation",
    address: internalIp(100 + i),
    os: "windows" as const,
  })),
];

/** Hosts that break a hardening standard, for the labels. */
export const LONG_SESSION_LOCK_HOSTS = ["ws-004", "ws-009"];
export const ROOT_LOGIN_HOST = "app-07";

export const hostPath = (name: string) => `configs/hosts/${name}.txt`;

function linuxSettings(host: Host): string[] {
  const internetFacing = host.name.startsWith("web-");
  return [
    "[sshd]",
    `PermitRootLogin ${host.name === ROOT_LOGIN_HOST ? "yes" : "no"}`,
    "PasswordAuthentication no",
    "[pwquality]",
    "minlen = 14",
    "[auditd]",
    "active = yes",
    `remote_server = ${internalIp(50)}`,
    "[session]",
    "TMOUT = 900",
    ...(internetFacing ? ["[application_control]", "fapolicyd = not installed"] : []),
  ];
}

function windowsSettings(host: Host): string[] {
  const lock = LONG_SESSION_LOCK_HOSTS.includes(host.name) ? 1800 : 900;
  return [
    `Interactive logon: Machine inactivity limit = ${lock} seconds`,
    ...(host.name.startsWith("ws-")
      ? ["Application control enforcement mode = Enforced (blocking)"]
      : []),
    "Minimum password length = 8 characters (domain policy)",
    "Account lockout threshold = 5 invalid sign-in attempts",
    "Audit logon events = Success, Failure",
    "Local administrator account = Disabled",
  ];
}

function hostFile(host: Host): PackFile {
  return textFile(
    { path: hostPath(host.name), kind: "config", title: `Configuration export for ${host.name}` },
    [
      BANNER,
      `Configuration export: ${host.name}`,
      `Generated: ${EXPORTED}`,
      `Role: ${host.role}`,
      `Address: ${host.address}`,
      "",
      ...(host.os === "linux" ? linuxSettings(host) : windowsSettings(host)),
    ],
  );
}

/** The quote that shows the multi-factor exclusion, for the labels. */
export const MFA_EXCLUSION = "Group: Legacy-Integration (14 members)";
export const LOG_RETENTION = "Total retention: 90 days";

const LEGACY_INTEGRATION_MEMBERS = STAFF.slice(0, 14);

const identityFiles: readonly PackFile[] = [
  csvFile(
    {
      path: "configs/identity/conditional-access-policies.csv",
      kind: "config",
      title: "Conditional access policy export",
    },
    [
      ["Policy", "State", "Users included", "Users excluded", "Grant control"],
      [
        "CA-01 Require MFA for administrators",
        "On",
        "Role: All administrators",
        "None",
        "Require phishing-resistant MFA",
      ],
      ["CA-02 Require MFA for all users", "On", "All users", MFA_EXCLUSION, "Require MFA"],
      [
        "CA-03 Block legacy authentication",
        "On",
        "All users",
        "Group: Legacy-Integration",
        "Block access",
      ],
      [
        "CA-04 Require compliant device for administrators",
        "Report-only",
        "Role: All administrators",
        "None",
        "Require compliant device",
      ],
    ],
  ),
  csvFile(
    {
      path: "configs/identity/legacy-integration-group-members.csv",
      kind: "config",
      title: "Legacy-Integration group membership export",
    },
    [
      ["Display name", "Sign-in name", "Account type"],
      ...LEGACY_INTEGRATION_MEMBERS.map((name) => [name, emailOf(name), "Standard user"]),
    ],
  ),
  textFile(
    {
      path: "configs/identity/domain-password-policy.txt",
      kind: "config",
      title: "Domain password policy export",
    },
    [
      BANNER,
      "Default domain password policy",
      `Generated: ${EXPORTED}`,
      "Minimum password length: 8",
      "Password history: 24 passwords",
      "Lockout threshold: 5",
      "Lockout duration: 15 minutes",
    ],
  ),
  textFile(
    {
      path: "configs/identity/inactive-account-automation.txt",
      kind: "config",
      title: "Inactive account automation settings",
    },
    [
      BANNER,
      "Scheduled task: disable inactive accounts",
      `Generated: ${EXPORTED}`,
      "Disable standard user accounts after 45 days without sign-in: Enabled",
      "Schedule: daily at 02:00",
      "Last run: 2026-11-29 02:00, 3 accounts disabled",
    ],
  ),
  csvFile(
    {
      path: "configs/identity/privileged-accounts.csv",
      kind: "config",
      title: "Privileged account export",
    },
    [
      ["Account", "Owner", "Role", "Last sign-in", "State"],
      ["adm-jfairweather", "Jamie Fairweather", "Domain administrator", "2026-11-27", "Enabled"],
      ["adm-clindqvist", "Casey Lindqvist", "Server administrator", "2026-11-28", "Enabled"],
      ["adm-dmoreaupatel", "Drew Moreau-Patel", "Network administrator", "2026-11-20", "Enabled"],
      [
        "adm-acalloway",
        "Avery Calloway",
        "Server administrator",
        "2026-08-30",
        "Disabled (inactive 45 days)",
      ],
      ["adm-tbrandvold", "Taylor Brandvold", "Log platform administrator", "2026-11-25", "Enabled"],
      ["bg-admin-01", "Break-glass", "Domain administrator", "2026-02-14", "Enabled"],
    ],
  ),
];

const firewallRow = (
  id: number,
  source: string,
  destination: string,
  port: string,
  action: string,
  note: string,
): Cell[] => [`R${pad(id, 3)}`, source, destination, port, action, note];

const otherConfigFiles: readonly PackFile[] = [
  csvFile(
    {
      path: "configs/network/edge-firewall-rules.csv",
      kind: "config",
      title: "Edge firewall rule export",
    },
    [
      ["Rule", "Source", "Destination", "Port", "Action", "Comment"],
      firewallRow(
        1,
        "Any",
        `${publicIp(11)}-${publicIp(16)}`,
        "443/tcp",
        "Allow",
        "Public web traffic",
      ),
      firewallRow(
        2,
        "Any",
        `${publicIp(11)}-${publicIp(16)}`,
        "80/tcp",
        "Allow",
        "Redirect to HTTPS",
      ),
      firewallRow(
        3,
        "192.0.2.0/24",
        internalIp(61),
        "3389/tcp",
        "Allow",
        "Vendor support access approved by the change board",
      ),
      firewallRow(4, "Any", "Any", "Any", "Deny", "Default deny"),
    ],
  ),
  csvFile(
    {
      path: "configs/network/internal-firewall-rules.csv",
      kind: "config",
      title: "Internal firewall rule export",
    },
    [
      ["Rule", "Source", "Destination", "Port", "Action", "Comment"],
      firewallRow(
        10,
        `${internalIp(61)}-${internalIp(62)}`,
        `${internalIp(21)}-${internalIp(46)}`,
        "22/tcp",
        "Allow",
        "Administration from jump hosts",
      ),
      firewallRow(
        11,
        `${internalIp(21)}-${internalIp(30)}`,
        `${internalIp(41)}-${internalIp(46)}`,
        "5432/tcp",
        "Allow",
        "Application to database",
      ),
      firewallRow(
        12,
        `${internalIp(61)}-${internalIp(62)}`,
        "Any external",
        "Any",
        "Deny",
        "Jump hosts have no internet access",
      ),
      firewallRow(13, "Any", internalIp(50), "514/tcp", "Allow", "Log forwarding"),
      firewallRow(14, "Any", "Any", "Any", "Deny", "Default deny"),
    ],
  ),
  textFile(
    {
      path: "configs/logging/log-platform-retention.txt",
      kind: "config",
      title: "Log platform retention settings",
    },
    [
      BANNER,
      "Central log platform: retention settings",
      `Generated: ${EXPORTED}`,
      "Hot storage retention: 30 days",
      "Archive retention: 60 days",
      LOG_RETENTION,
      "Sources reporting: 46 of 46 hosts",
    ],
  ),
  csvFile({ path: "configs/backup/backup-jobs.csv", kind: "config", title: "Backup job export" }, [
    ["Job", "Scope", "Schedule", "Retention", "Copy to second site"],
    ["NIGHTLY-DB", "db-01 to db-06", "Daily 23:00", "90 days", "Yes"],
    ["NIGHTLY-APP", "app-01 to app-10 settings and data", "Daily 01:00", "90 days", "Yes"],
    ["NIGHTLY-WEB", "web-01 to web-06 settings", "Daily 02:00", "90 days", "Yes"],
    ["WEEKLY-DC", "dc-01 and dc-02 system state", "Sunday 03:00", "90 days", "Yes"],
  ]),
];

export const CONFIG_FILES: readonly PackFile[] = [
  ...HOSTS.map(hostFile),
  ...identityFiles,
  ...otherConfigFiles,
];
