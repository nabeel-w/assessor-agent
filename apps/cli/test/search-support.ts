import { expect } from "bun:test";
import { SearchReport } from "@aa/core";
import { newWorld } from "./engagement-support.ts";
import { evidencePack } from "./ingest-support.ts";
import { SOURCE } from "./parse-fixtures.ts";

/** Synthetic evidence only (guardrail 6); the canary must never reach the disk in clear. */
export const CANARY = "Canaryp3t1searchword";
export const PACK = {
  "policies/patching.md": "# Patching\n\nApplications are patched within two weeks (ISM-1690).\n",
  "policies/mfa.txt": `Multi-factor authentication (MFA) protects privileged accounts, see ISM-1173.\nThe ${CANARY} applies.\n`,
  "registers/tls.csv": "Service,Protocol\nPortal,TLS 1.3\n",
};

export const searchReport = (stdout: string) => SearchReport.parse(JSON.parse(stdout));

/** A new engagement with `PACK` ingested, and `aa search … --engagement <id>` on it. */
export async function ingestedWorld() {
  const world = await newWorld();
  const { engagementId: id } = await world.init();
  const root = await evidencePack(PACK);
  const ingest = await world.run(["ingest", root, "--engagement", id, "--json"], {
    parseCommand: SOURCE,
  });
  expect(ingest.code).toBe(0);
  const search = (...args: string[]) => world.run(["search", ...args, "--engagement", id]);
  return { world, id, search };
}
