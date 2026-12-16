import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runBuild } from "@aa/tools-build/run";
import type { Target } from "@aa/tools-build/targets";
import { EMBEDDED_DATA } from "@aa/tools-checks/embedded-data";
import {
  compareSums,
  describeDiff,
  type FileDigest,
  isIdentical,
  parseSums,
  SUMS_FILE,
} from "#src/checksums.ts";
import type { Command } from "#src/cli-args.ts";
import {
  fromRoot,
  ReleaseError,
  readProduct,
  repo,
  resolveEpoch,
  runtimeVersion,
} from "#src/context.ts";
import { epochToIso, reproducibleEnv } from "#src/epoch.ts";
import { writeSums } from "#src/files.ts";
import { readInventory } from "#src/inventory.ts";
import {
  disallowed,
  embeddedLicences,
  formatLicenceReport,
  LICENCE_REPORT_FILE,
  LICENCE_TEXTS,
  licenceTextFile,
} from "#src/licence-report.ts";
import { buildSbom, formatSbom, SBOM_FILE } from "#src/sbom.ts";

/** Exit codes of the CLI contract: 1 for something the user can fix, 3 for a failed build. */
export const EXIT_USER = 1;
export const EXIT_INTERNAL = 3;

const say = (line: string) => process.stdout.write(`${line}\n`);

/** Builds the targets into an emptied release folder with a fixed epoch, time zone and locale. */
async function build(outDir: string, targets: readonly Target[]): Promise<number> {
  const env = reproducibleEnv(process.env, resolveEpoch(process.env));
  rmSync(fromRoot(outDir), { recursive: true, force: true });
  say(`SOURCE_DATE_EPOCH=${env.SOURCE_DATE_EPOCH}`);
  for (const target of targets) {
    if (!(await runBuild(target, { outDir, env }))) return EXIT_INTERNAL;
  }
  return 0;
}

/** Two clean builds into separate folders; fails unless every file has the same SHA-256. */
async function reproduce(targets: readonly Target[]): Promise<number> {
  const sums: FileDigest[][] = [];
  for (const side of ["a", "b"]) {
    const outDir = `dist/reproduce/${side}`;
    const code = await build(outDir, targets);
    if (code !== 0) return code;
    sums.push(await writeSums(fromRoot(outDir)));
  }
  return reportComparison(sums[0] ?? [], sums[1] ?? []);
}

function reportComparison(first: readonly FileDigest[], second: readonly FileDigest[]): number {
  const diff = compareSums(first, second);
  if (isIdentical(diff)) {
    say(`reproducible: ${first.length} files have identical SHA-256 in both builds`);
    return 0;
  }
  for (const line of describeDiff(diff)) say(line);
  say("not reproducible: the builds differ");
  return EXIT_USER;
}

async function readSums(path: string): Promise<readonly FileDigest[]> {
  const file = Bun.file(path);
  if (!(await file.exists())) throw new ReleaseError(`no such checksums file: ${path}`);
  const parsed = parseSums(await file.text());
  if (!parsed.ok) throw new ReleaseError(`${path}: ${parsed.message}`);
  return parsed.digests;
}

function inventory() {
  const packages = readInventory(repo);
  if (packages === undefined) throw new ReleaseError("bun.lock is missing or cannot be parsed");
  return packages;
}

async function writeOut(outDir: string, name: string, text: string): Promise<void> {
  mkdirSync(fromRoot(outDir), { recursive: true });
  await Bun.write(join(fromRoot(outDir), name), text);
  say(`wrote ${outDir}/${name}`);
}

/** The full text of a licence the release ships for embedded data. */
function licenceText(spdx: string): string {
  const path = LICENCE_TEXTS.get(spdx);
  const text = path === undefined ? undefined : repo.readText(path);
  if (text === undefined) throw new ReleaseError(`no licence text for ${spdx} (LICENCE_TEXTS)`);
  return text;
}

/** Runs one parsed command and returns its exit code. */
export async function run(command: Command): Promise<number> {
  switch (command.name) {
    case "build":
      return build(command.outDir, command.targets);
    case "reproduce":
      return reproduce(command.targets);
    case "sbom": {
      const timestamp = epochToIso(resolveEpoch(process.env));
      const sbom = buildSbom(readProduct(undefined), runtimeVersion(), timestamp, inventory());
      await writeOut(command.outDir, SBOM_FILE, formatSbom(sbom));
      return 0;
    }
    case "licences": {
      const { packages } = inventory();
      await writeOut(
        command.outDir,
        LICENCE_REPORT_FILE,
        formatLicenceReport(readProduct(undefined), runtimeVersion(), packages, EMBEDDED_DATA),
      );
      for (const spdx of embeddedLicences(EMBEDDED_DATA)) {
        await writeOut(command.outDir, licenceTextFile(spdx), licenceText(spdx));
      }
      const bad = disallowed(packages);
      for (const pkg of bad) {
        const id = `${pkg.name}@${pkg.version}`;
        say(
          pkg.verdict === "not-installed"
            ? `not installed: ${id}; run bun install --frozen-lockfile`
            : `not allowed: ${id} (${pkg.licence ?? "none"})`,
        );
      }
      return bad.length === 0 ? 0 : EXIT_USER;
    }
    case "checksums": {
      const digests = await writeSums(fromRoot(command.outDir));
      say(`wrote ${command.outDir}/${SUMS_FILE} (${digests.length} files)`);
      return 0;
    }
    case "compare":
      return reportComparison(await readSums(command.first), await readSums(command.second));
    case "version":
      say(readProduct(command.tag).version);
      return 0;
  }
}
