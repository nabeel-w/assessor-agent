import { expect } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { GapsReport, RfiReport, RuleSettingsReport } from "@aa/core";
import { newWorld } from "./engagement-support.ts";
import { evidencePack } from "./ingest-support.ts";
import { SOURCE } from "./parse-fixtures.ts";

/**
 * A small synthetic engagement for the rules commands (guardrail 6): an access control policy
 * whose review is overdue on the assessment date, and an annex that lists two of the fixture
 * release's PROTECTED baseline (ISM-9001 to ISM-9009) and cites the policy and a missing
 * incident response plan. The canary is in the assessor's settings and requests only: it must
 * never reach the disk in clear.
 */
export const CANARY = "Canaryp3t5settingsword";

export const PACK = {
  "policies/access.md": [
    "# Synthetic Services - Access Control Policy",
    "Document ID: POL-001",
    "Version: 1.0",
    "Status: Approved",
    "Approved: 2025-01-10",
    "Next review due: 2026-01-10",
    "",
    "## 1 Purpose",
    "Access is granted on need.",
    "",
  ].join("\n"),
  "registers/annex.csv": [
    "Control,Implementation statement,Status",
    "ISM-9001,Privileged access is reviewed; see POL-001 section 4.,Effective",
    "ism-9002,Incidents are handled per IRP-001.,Effective",
    "",
  ].join("\n"),
};

export const EXPECTED = [
  { documentId: "POL-001", title: "Access control policy" },
  { documentId: "IRP-001", title: `Incident response plan ${CANARY}` },
];

/**
 * A new engagement with `PACK` ingested, made with `aa init` and `initArgs`; `aa <command> …
 * --engagement <id>` on it.
 */
export async function rulesWorld(...initArgs: string[]) {
  const world = await newWorld();
  const { engagementId: id } = await world.init(...initArgs);
  const root = await evidencePack(PACK);
  const ingest = await world.run(["ingest", root, "--engagement", id, "--json"], {
    parseCommand: SOURCE,
  });
  expect(ingest.code).toBe(0);
  const aa = (...args: string[]) => world.run([...args, "--engagement", id]);
  /** A settings file next to the evidence, with `value` as JSON. */
  const settingsFile = async (name: string, value: unknown) => {
    const path = join(root, "..", name);
    await writeFile(path, JSON.stringify(value));
    return path;
  };
  const outPath = (name: string) => join(root, "..", name);
  return { world, id, aa, settingsFile, outPath };
}

export const gapsReport = (stdout: string) => GapsReport.parse(JSON.parse(stdout));
export const rfiReport = (stdout: string) => RfiReport.parse(JSON.parse(stdout));
export const settingsReport = (stdout: string) => RuleSettingsReport.parse(JSON.parse(stdout));
