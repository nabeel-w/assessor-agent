/**
 * Service tickets: patch changes, incidents, privileged access requests and offboarding.
 * Generated from a fixed seed. Seeded on purpose: three critical patches to internet-facing
 * servers missed the two-week timeframe, three privileged access requests have no approval,
 * two leavers kept their accounts for days, and two incident tickets hold a pasted credential
 * and a caller's personal details (FR-49).
 */
import { type PackFile, textFile } from "./formats.ts";
import { addDays, BANNER, PEOPLE, pad, STAFF, seededRandom } from "./org.ts";

const random = seededRandom(0x5eed43);
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));

const ticketId = (prefix: string, n: number) => `${prefix}-2026-${pad(n, 4)}`;
export const ticketPath = (folder: string, id: string) =>
  `tickets/${folder}/${id.toLowerCase()}.txt`;

function ticket(folder: string, id: string, kind: string, lines: readonly string[]): PackFile {
  return textFile({ path: ticketPath(folder, id), kind: "ticket", title: `${kind} ${id}` }, [
    BANNER,
    `${kind}: ${id}`,
    ...lines,
  ]);
}

/** Critical patches to internet-facing servers applied after two weeks: ticket number and days. */
export const LATE_PATCHES: ReadonlyMap<number, number> = new Map([
  [17, 21],
  [33, 16],
  [51, 25],
]);

const SYSTEM_GROUPS = [
  { systems: "web-01 to web-06", internetFacing: true },
  { systems: "app-01 to app-10", internetFacing: false },
  { systems: "db-01 to db-06", internetFacing: false },
  { systems: "ws-001 to ws-020", internetFacing: false },
] as const;

/** The note on a patch ticket that says how long the patch took. */
export const patchNote = (days: number) =>
  `Notes: Patched ${days} days after the vendor released the update.`;

function changeTicket(n: number): PackFile {
  const id = ticketId("CHG", n);
  const late = LATE_PATCHES.get(n);
  const group = late === undefined ? SYSTEM_GROUPS[n % SYSTEM_GROUPS.length] : SYSTEM_GROUPS[0];
  const severity = late === undefined ? pick(["Critical", "High", "Moderate"]) : "Critical";
  const released = addDays("2026-01-05", n * 4);
  const days = late ?? (group?.internetFacing === true ? between(2, 10) : between(3, 25));
  return ticket("changes", id, "Change ticket", [
    `Title: Apply vendor security update VSU-2026-${pad(n, 3)}`,
    "Type: Security patch",
    `Severity: ${severity}`,
    `Systems: ${group?.systems}`,
    `Vendor release date: ${released}`,
    `Requested by: ${PEOPLE.admin.name}`,
    `Approved by: ${PEOPLE.opsManager.name}, change board, ${addDays(released, 1)}`,
    `Implemented: ${addDays(released, days)}`,
    "Result: Successful",
    late === undefined
      ? patchNote(days)
      : `${patchNote(days)} Deployment waited for the application release freeze to end.`,
  ]);
}

const INCIDENT_CATEGORIES = [
  "Phishing email reported",
  "Malware alert on a workstation",
  "Repeated account lockouts",
  "Suspicious sign-in from a new country",
  "Lost laptop",
] as const;

/** Text pasted into incident tickets that a redaction check must find (FR-49). */
export const PASTED_SECRET = "svc-backup password: Example-Only-Passw0rd-12";
export const CALLER_DETAILS =
  "Caller's personal mobile 0491 570 156 and home address 12 Example Street, Faketown were recorded for the call back.";
export const SECRET_INCIDENT = 12;
export const PERSONAL_INCIDENT = 21;

function incidentTicket(n: number): PackFile {
  const id = ticketId("INC", n);
  const detected = addDays("2026-01-12", n * 10);
  const hour = pad(between(8, 17), 2);
  const extra =
    n === SECRET_INCIDENT
      ? [
          `Investigation notes: the analyst pasted the account details for the restore job: ${PASTED_SECRET}`,
        ]
      : n === PERSONAL_INCIDENT
        ? [`Investigation notes: ${CALLER_DETAILS}`]
        : [];
  return ticket("incidents", id, "Incident ticket", [
    `Category: ${INCIDENT_CATEGORIES[n % INCIDENT_CATEGORIES.length]}`,
    `Severity: ${pick(["Low", "Low", "Medium"])}`,
    `Detected: ${detected} ${hour}:05`,
    `Analyst: ${PEOPLE.analyst.name}`,
    `CISO notified: ${detected} ${hour}:${pad(between(20, 55), 2)}`,
    ...extra,
    "Resolution: Contained and closed; no data was affected.",
  ]);
}

/** Privileged access requests granted with no approval recorded. */
export const UNAPPROVED_REQUESTS = [8, 19, 27];
export const NO_APPROVAL = "Approved by: no approval recorded";

const PRIVILEGED_ROLES = [
  "Server administrator",
  "Database administrator",
  "Log platform administrator",
  "Network administrator",
] as const;

function accessRequest(n: number): PackFile {
  const id = ticketId("REQ", n);
  const requested = addDays("2026-01-20", n * 9);
  return ticket("access", id, "Access request", [
    `Requested for: ${STAFF[n % STAFF.length]}`,
    `Access: ${PRIVILEGED_ROLES[n % PRIVILEGED_ROLES.length]} (privileged)`,
    "Justification: on-call support duties for the case platform",
    `Requested: ${requested}`,
    UNAPPROVED_REQUESTS.includes(n)
      ? NO_APPROVAL
      : `Approved by: ${PEOPLE.owner.name}, ${PEOPLE.owner.role}, ${addDays(requested, 1)}`,
    `Account created: ${addDays(requested, 2)}`,
  ]);
}

/** Leavers whose accounts stayed enabled: ticket number and days late. */
export const LATE_OFFBOARDING: ReadonlyMap<number, number> = new Map([
  [4, 4],
  [9, 6],
]);

export const offboardingNote = (days: number) =>
  days === 0
    ? "Accounts disabled on the last working day."
    : `Accounts disabled ${days} days after the last working day.`;

function offboardingTicket(n: number): PackFile {
  const id = ticketId("OFF", n);
  const lastDay = addDays("2026-02-06", n * 28);
  const late = LATE_OFFBOARDING.get(n) ?? 0;
  return ticket("offboarding", id, "Offboarding ticket", [
    `Leaver: ${STAFF[(n * 3) % STAFF.length]}`,
    `Last working day: ${lastDay}`,
    `Raised by: ${PEOPLE.hr.name}`,
    `Accounts disabled: ${addDays(lastDay, late)} 17:30`,
    offboardingNote(late),
  ]);
}

const numbers = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

export const changeId = (n: number) => ticketId("CHG", n);
export const incidentId = (n: number) => ticketId("INC", n);
export const requestId = (n: number) => ticketId("REQ", n);
export const offboardingId = (n: number) => ticketId("OFF", n);

export const TICKET_FILES: readonly PackFile[] = [
  ...numbers(80).map(changeTicket),
  ...numbers(30).map(incidentTicket),
  ...numbers(30).map(accessRequest),
  ...numbers(10).map(offboardingTicket),
];
