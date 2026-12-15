import { readFileSync } from "node:fs";
import { errorMessage, type SpikeResult } from "#src/result.ts";

/** Column order follows the BUILD-SPEC platform matrix. */
const PLATFORMS = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
  "win32-arm64",
] as const;

const platformOf = (r: SpikeResult): string => `${r.platform}-${r.arch}`;

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function escapeCell(text: string): string {
  return text.replaceAll("|", "\\|").replaceAll("\n", " ");
}

/** Item × platform; each cell lists `mode: status` for every mode that ran there. */
export function statusMatrix(results: readonly SpikeResult[]): string {
  const items = unique(results.map((r) => r.item));
  const lines = [
    `| Item | ${PLATFORMS.join(" | ")} |`,
    `|---|${PLATFORMS.map(() => "---").join("|")}|`,
  ];
  for (const item of items) {
    const cells = PLATFORMS.map((platform) => {
      const here = results.filter((r) => r.item === item && platformOf(r) === platform);
      return here.length ? here.map((r) => `${r.mode}: ${r.status}`).join("<br>") : "not run";
    });
    lines.push(`| ${item} | ${cells.join(" | ")} |`);
  }
  return lines.join("\n");
}

/** Every result with its detail and duration, grouped by item. */
export function detailTable(results: readonly SpikeResult[]): string {
  const lines = ["| Item | Platform | Mode | Status | ms | Detail |", "|---|---|---|---|---|---|"];
  const sorted = [...results].sort(
    (a, b) =>
      a.item.localeCompare(b.item) ||
      PLATFORMS.indexOf(platformOf(a) as (typeof PLATFORMS)[number]) -
        PLATFORMS.indexOf(platformOf(b) as (typeof PLATFORMS)[number]) ||
      a.mode.localeCompare(b.mode),
  );
  for (const r of sorted) {
    lines.push(
      `| ${r.item} | ${platformOf(r)} | ${r.mode} | ${r.status} | ${r.durationMs} | ${escapeCell(r.detail)} |`,
    );
  }
  return lines.join("\n");
}

function readResults(paths: readonly string[]): SpikeResult[] {
  return paths.flatMap((path) => JSON.parse(readFileSync(path, "utf8")) as SpikeResult[]);
}

function main(paths: readonly string[]): number {
  if (paths.length === 0) {
    process.stderr.write("usage: report.ts <results.json>...\n");
    return 1;
  }
  const results = readResults(paths);
  process.stdout.write(`${statusMatrix(results)}\n\n${detailTable(results)}\n`);
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`spike report: ${errorMessage(err)}\n`);
    process.exitCode = 3;
  }
}
