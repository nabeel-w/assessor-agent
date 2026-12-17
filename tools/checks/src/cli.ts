#!/usr/bin/env bun
import { resolve } from "node:path";
import { CHECKS } from "#src/checks/index.ts";
import { diskRepo, type Repo } from "#src/repo.ts";
import type { CheckReport, Violation } from "#src/types.ts";

/** Usage: bun tools/checks/src/cli.ts <check|all> [repo-root]. Exits 1 on any violation, 2 on bad usage. */

const formatViolation = (v: Violation) =>
  `  ${v.line > 0 ? `${v.file}:${v.line}` : v.file}  [${v.rule}] ${v.message}`;

function printReport(name: string, report: CheckReport): void {
  const status = report.violations.length === 0 ? "ok" : `${report.violations.length} violation(s)`;
  process.stdout.write(`check:${name}: ${status}\n`);
  if (report.summary) process.stdout.write(`${report.summary.replace(/^/gm, "  ")}\n`);
  for (const v of report.violations) process.stdout.write(`${formatViolation(v)}\n`);
}

/** Runs a check; an error it throws (a symlink loop, say) is reported as a violation. */
function runCheck(check: (repo: Repo) => CheckReport, repo: Repo): CheckReport {
  try {
    return check(repo);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { violations: [{ file: ".", line: 0, rule: "check/error", message }] };
  }
}

function main(argv: readonly string[]): number {
  const [requested, rootArg] = argv;
  const names = requested === "all" ? Object.keys(CHECKS) : [requested ?? ""];
  const unknown = names.filter((name) => !(name in CHECKS));
  if (unknown.length > 0) {
    process.stderr.write(
      `usage: cli.ts <${[...Object.keys(CHECKS), "all"].join("|")}> [repo-root]\n`,
    );
    return 2;
  }
  const repo = diskRepo(resolve(rootArg ?? process.cwd()));
  let failed = false;
  for (const name of names) {
    const check = CHECKS[name];
    if (check === undefined) continue;
    const report = runCheck(check, repo);
    printReport(name, report);
    failed ||= report.violations.length > 0;
  }
  return failed ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
