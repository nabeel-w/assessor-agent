import { expect, mock, spyOn } from "bun:test";
import * as fsp from "node:fs/promises";
import { join } from "node:path";
import { checkDestructionRecord, destructionRecordText, signDestructionRecord } from "@aa/audit";
import type { EngagementId } from "@aa/core";
import { auditKeyPinEntryName, createAuditSigningKey, kekEntryName } from "@aa/crypto";
import { readDestructionRecord } from "@aa/store";
import { newSession, unwrap } from "@aa/store/testing";
import { engagementFolders, newWorld } from "./engagement-support.ts";

/** What `aa destroy` past its point of no return leaves, and how its tests get there. */

export const SET_ASIDE = "engagement.toml.destroying";
export const UNFINISHED = "erasing it did not finish: run aa destroy again";

/** A rejected file-system call with an errno code, as Node gives it. */
export const failing = (code: string) =>
  Promise.reject(Object.assign(new Error("synthetic"), { code }));

/** A new engagement, `aa destroy --json` on it, and what is on disk and in the keychain. */
export async function created(options: { keychain?: boolean } = {}) {
  const world = await newWorld(options);
  const report = await world.init();
  const id = report.engagementId;
  const destroy = (overrides = {}, args: readonly string[] = []) =>
    world.run(["destroy", "--engagement", id, "--yes", "--json", ...args], overrides);
  const manifest = join(report.path, "engagement.toml");
  const recordFile = join(world.dataRoot, "destroyed", `${id}.json`);
  const publicKeyArgs = ["--public-key", report.auditPublicKey] as const;
  const record = async () => {
    const text = await readDestructionRecord(world.dataRoot, id);
    if (!text.ok || text.value === null) return null;
    const publicKey = Uint8Array.fromBase64(report.auditPublicKey);
    const checked = await checkDestructionRecord(text.value, publicKey);
    return checked.ok ? checked.value : null;
  };
  const gone = async () => {
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
    expect(await world.keyStore.get(kekEntryName(id))).toEqual({ ok: true, value: null });
    expect(await world.keyStore.get(auditKeyPinEntryName(id))).toEqual({ ok: true, value: null });
  };
  return { world, report, id, destroy, manifest, recordFile, publicKeyArgs, record, gone };
}

export type Created = Awaited<ReturnType<typeof created>>;

/** Destroys with the unlink of the set-aside manifest failing, as `chattr +a` makes it. */
export async function stoppedAfterOverwrite(engagement: Created) {
  const realRm = fsp.rm;
  spyOn(fsp, "rm").mockImplementation((path, options) =>
    String(path).endsWith(SET_ASIDE) ? failing("EPERM") : realRm(path, options),
  );
  const result = await engagement.destroy();
  mock.restore();
  return result;
}

/**
 * A destruction record anyone could write: valid, naming `engagementId`, and signed with a fresh
 * key of its own (the review of #108, B3), so it verifies only against the key it names.
 */
export async function forgedRecord(engagementId: EngagementId): Promise<string> {
  const session = await newSession();
  const made = unwrap(await createAuditSigningKey(unwrap(session.rootKey()), engagementId));
  const record = await signDestructionRecord(made.signer, {
    engagementId,
    destroyedAt: "2000-01-02T03:04:05.000Z",
    auditStatus: "intact",
    auditEntries: 4,
    auditHead: "01".repeat(32),
  });
  return destructionRecordText(unwrap(record));
}
