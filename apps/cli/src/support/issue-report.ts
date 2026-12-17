import type { CheckStatus, CrashReport, DoctorCheckName, Libc, SupportReport } from "@aa/core";
import { type HostInput, hostFacts } from "#src/support/host-facts.ts";

export interface SupportInput {
  readonly host: HostInput;
  readonly libc: Libc;
  /** The doctor's checks; only each one's name and status are kept, never its detail text. */
  readonly checks: readonly { readonly name: DoctorCheckName; readonly status: CheckStatus }[];
  readonly crashes: SupportReport["crashes"];
}

/**
 * The issue report (P7-T3): built only from closed sets, versions, check statuses and crash
 * reports that passed the strict schema. The doctor's detail text and the data root's path are
 * left out, because they can name the user's folders.
 */
export const buildSupportReport = (input: SupportInput): SupportReport => ({
  ...hostFacts(input.host),
  libc: input.libc,
  checks: input.checks.map(({ name, status }) => ({ name, status })),
  crashes: input.crashes,
});

const UNKNOWN = "unknown";

const PREAMBLE = [
  "<!-- Prepared by `aa support`. It holds no client data: only versions, the platform, check",
  "     results and redacted crash reports (SUPPORT.md). Nothing was sent anywhere.",
  "     Read it all before you share it, and keep what you add free of client data. -->",
  "",
  "## What happened",
  "",
  "_In your own words. Never include evidence, file or folder names from an engagement, client",
  "names, prompts, model replies, keys or passphrases._",
  "",
  "## What you expected",
  "",
  "## How to reproduce (synthetic data only)",
  "",
];

function environment(report: SupportReport): string[] {
  const libc = report.libc === "not_applicable" ? "" : ` (${report.libc})`;
  return [
    "## Environment (from `aa support`)",
    "",
    "| | |",
    "|---|---|",
    `| aa | ${report.version ?? UNKNOWN} |`,
    `| Platform | ${report.platform ?? UNKNOWN} ${report.arch ?? UNKNOWN}${libc} |`,
    `| Bun | ${report.bun ?? UNKNOWN} |`,
    "",
    "## Checks (`aa doctor --offline`)",
    "",
    "| Check | Status |",
    "|---|---|",
    ...report.checks.map((check) => `| ${check.name} | ${check.status} |`),
    "",
  ];
}

function crash(report: CrashReport): string[] {
  const command = report.command === undefined ? "`aa`" : `\`aa ${report.command}\``;
  const code = report.error.code === undefined ? [] : [`- Error code: ${report.error.code}`];
  const frames =
    report.frames.length === 0
      ? ["- Frames: none kept"]
      : ["- Frames:", ...report.frames.map((f) => `  - \`${f.file}:${f.line}:${f.column}\``)];
  return [
    `### ${report.at}: ${command} crashed with ${report.error.name}`,
    "",
    `- aa ${report.version ?? UNKNOWN} on ${report.platform ?? UNKNOWN} ${report.arch ?? UNKNOWN}`,
    ...code,
    ...frames,
    "",
  ];
}

function crashes({ total, unreadable, shown }: SupportReport["crashes"]): string[] {
  const summary =
    total === 0
      ? "None saved."
      : `${total} saved, ${unreadable} unreadable (not shown); the newest ${shown.length}:`;
  return ["## Crash reports", "", summary, "", ...shown.flatMap(crash)];
}

/** The issue body as Markdown, ready to paste into the repository's pilot issue form. */
export const renderSupportMarkdown = (report: SupportReport): string =>
  [...PREAMBLE, ...environment(report), ...crashes(report.crashes)].join("\n");
