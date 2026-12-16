import { afterAll } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { systemClock } from "@aa/core";
import { readFixture } from "@aa/parse/testing";
import { CHUNKS_TABLE, EVIDENCE_FILES_TABLE } from "@aa/store";
import { unwrap } from "@aa/store/testing";
import { closeEngagement, openEngagement } from "#src/engagement/session.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import type { World } from "./engagement-support.ts";

/** The synthetic parse fixtures an evidence pack is made of, and where each goes in it. */
export const PACK_FILES: Readonly<Record<string, string>> = {
  "policies/sample.docx": "sample.docx",
  "policies/sample.md": "sample.md",
  "policies/sample.pdf": "sample.pdf",
  "registers/sample.csv": "sample.csv",
  "registers/sample.xlsx": "sample.xlsx",
  "mail/sample.eml": "sample.eml",
  "mail/sample.msg": "sample.msg",
  "scans/sample.png": "sample.png",
  "sample.txt": "sample.txt",
  "sample.zip": "sample.zip",
};

/** A folder `evidence` under the OS temp folder holding `files`, removed when the test file ends. */
export async function evidencePack(
  files: Record<string, string | Uint8Array> = {},
): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), "aa-ingest-cli-"));
  afterAll(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "evidence");
  await mkdir(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

/** The fixtures of `PACK_FILES` as an evidence pack's contents. */
export async function fixturePack(): Promise<Record<string, Uint8Array>> {
  const entries = Object.entries(PACK_FILES);
  return Object.fromEntries(
    await Promise.all(entries.map(async ([path, file]) => [path, await readFixture(file)])),
  );
}

/**
 * What the engagement holds, read back with its keys: each stored file by its stored path, with
 * its type, status and chunks as stored (without ids), oldest first.
 */
export async function storedEvidence(world: World, engagementId: string) {
  const deps = {
    keyStore: world.keyStore,
    env: world.env,
    prompter: nonInteractivePrompter,
    warn: () => undefined,
    clock: systemClock,
  };
  const opened = unwrap(await openEngagement(world.dataRoot, engagementId, "any", deps));
  const files = unwrap(await opened.store.list(EVIDENCE_FILES_TABLE));
  const chunks = unwrap(await opened.store.list(CHUNKS_TABLE));
  unwrap(await closeEngagement(opened, "exit"));
  return files.map((file) => ({
    path: file.originalPath,
    mediaType: file.mediaType,
    parseStatus: file.parseStatus,
    ...(file.entries === undefined ? {} : { entries: file.entries.length }),
    chunks: chunks
      .filter((chunk) => chunk.fileId === file.id)
      .map(({ id: _id, fileId: _fileId, ...chunk }) => chunk),
  }));
}
