/**
 * Logs and the security committee's minutes. Seeded on purpose: the August 2026 minutes record
 * that privileged accounts were not revalidated this year.
 */
import { type PackFile, textFile } from "./formats.ts";
import { addDays, BANNER, internalIp, ORG, PEOPLE, pad, publicIp, seededRandom } from "./org.ts";

const random = seededRandom(0x10c5);
const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
const clock = () => `${pad(between(0, 23), 2)}:${pad(between(0, 59), 2)}:${pad(between(0, 59), 2)}`;

function authLog(host: string): PackFile {
  const lines = Array.from({ length: 40 }, (_, i) => {
    const day = addDays("2026-11-01", Math.floor(i / 2));
    return i % 7 === 3
      ? `${day} ${clock()} ${host} sshd: Failed password for invalid user admin from ${publicIp(200 + (i % 50))}`
      : `${day} ${clock()} ${host} sshd: Accepted publickey for jfairweather from ${internalIp(61)}`;
  });
  return textFile(
    {
      path: `logs/auth/${host}-auth-2026-11.log`,
      kind: "log",
      title: `Authentication log for ${host}, November 2026`,
    },
    [BANNER, ...lines],
  );
}

function backupLog(week: number): PackFile {
  const start = addDays("2026-11-02", (week - 1) * 7);
  const lines = Array.from({ length: 7 }, (_, i) => addDays(start, i)).flatMap((day) => [
    `${day} 23:00:00 NIGHTLY-DB started`,
    `${day} ${pad(between(0, 1), 2)}:${pad(between(10, 59), 2)}:00 NIGHTLY-DB completed successfully, ${between(400, 430)} GB copied to the second site`,
  ]);
  return textFile(
    {
      path: `logs/backup/backup-2026-11-week-${week}.log`,
      kind: "log",
      title: `Backup log, November 2026 week ${week}`,
    },
    [BANNER, ...lines],
  );
}

function patchLog(scope: "servers" | "workstations"): PackFile {
  const lines = Array.from({ length: 30 }, (_, i) => {
    const host = scope === "servers" ? `app-${pad((i % 10) + 1, 2)}` : `ws-${pad((i % 20) + 1, 3)}`;
    return `${addDays("2026-10-06", i % 9)} ${clock()} ${host} patch-agent: installed VSU-2026-0${60 + (i % 9)}, reboot complete`;
  });
  return textFile(
    {
      path: `logs/patching/patch-agent-${scope}-2026-10.log`,
      kind: "log",
      title: `Patch agent log for ${scope}, October 2026`,
    },
    [BANNER, ...lines],
  );
}

export const REVALIDATION_NOT_DONE =
  "The annual revalidation of privileged accounts has not been done this year; the System Owner will schedule it.";

const MEETINGS: readonly { date: string; items: readonly string[] }[] = [
  {
    date: "2025-02-19",
    items: [
      "Patch compliance was 94% for the quarter.",
      "The risk register was reviewed with no new high risks.",
    ],
  },
  {
    date: "2025-05-21",
    items: [
      "The password standard update was noted.",
      "Two phishing incidents were reported and closed.",
    ],
  },
  {
    date: "2025-08-20",
    items: [
      "Privileged accounts were revalidated by the System Owner in July 2025.",
      "Patch compliance was 96% for the quarter.",
    ],
  },
  {
    date: "2025-11-19",
    items: [
      "The logging and monitoring policy version 1.2 was approved.",
      "The backup policy rewrite was started.",
    ],
  },
  {
    date: "2026-02-18",
    items: [
      "The information security policy version 3.2 was endorsed for approval.",
      "The access control policy review is overdue and was assigned to the CISO.",
    ],
  },
  {
    date: "2026-05-20",
    items: [
      "The disaster recovery exercise is scheduled for late May.",
      "Application control for internet-facing servers was deferred to 2027 and the risk accepted.",
    ],
  },
  {
    date: "2026-08-19",
    items: [
      REVALIDATION_NOT_DONE,
      "Patch compliance dipped to 92% in September because of the release freeze.",
    ],
  },
  {
    date: "2026-11-18",
    items: [
      "The IRAP assessment starts on 30 November.",
      "The access control policy review is still overdue.",
    ],
  },
];

function minutes(meeting: { date: string; items: readonly string[] }): PackFile {
  return textFile(
    {
      path: `minutes/security-committee-${meeting.date}.md`,
      kind: "minutes",
      title: `Security committee minutes ${meeting.date}`,
    },
    [
      BANNER,
      "",
      `# ${ORG} security committee minutes, ${meeting.date}`,
      "",
      `Present: ${PEOPLE.ciso.name} (chair), ${PEOPLE.owner.name}, ${PEOPLE.opsManager.name}, ${PEOPLE.risk.name}`,
      "",
      ...meeting.items.map((item, i) => `${i + 1}. ${item}`),
    ],
  );
}

export const minutesPath = (date: string) => `minutes/security-committee-${date}.md`;

export const RECORD_FILES: readonly PackFile[] = [
  ...["web-01", "web-02", "app-03", "app-05", "db-02"].map(authLog),
  ...[1, 2, 3].map(backupLog),
  patchLog("servers"),
  patchLog("workstations"),
  ...MEETINGS.map(minutes),
];
