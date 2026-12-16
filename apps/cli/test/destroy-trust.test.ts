import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import * as fsp from "node:fs/promises";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import {
  aaError,
  DestroyReport,
  err,
  type KeyStorePort,
  systemClock,
  UnlockReport,
} from "@aa/core";
import { auditKeyPinEntryName, kekEntryName } from "@aa/crypto";
import { AUDIT_TABLE } from "@aa/store/audit";
import { unwrap } from "@aa/store/testing";
import { closeEngagement, openEngagement } from "#src/engagement/session.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import {
  type Created,
  created,
  failing,
  forgedRecord,
  SET_ASIDE,
  stoppedAfterOverwrite,
} from "./destroy-support.ts";
import { engagementFolders, jsonErrorCode } from "./engagement-support.ts";

/**
 * Whom a passphrase-less `aa destroy` re-run trusts (review of #108, B3 and note 1): only a
 * record that verifies against the key pinned at `aa init` or `--public-key`, only where no live
 * manifest is left, and never past a pin that could not be read. A record kept next to a live
 * engagement is removed at its next unlock.
 */

const NEEDS_KEY = "pass --public-key with the key aa init printed";
const OTHER_KEY = "signed with a key other than the one given";

afterEach(() => {
  mock.restore();
});

/** Nothing of the engagement was erased: its folder, and in the keychain its KEK and pin. */
async function untouched({ world, id }: Created, keychain: boolean) {
  expect(await engagementFolders(world.dataRoot)).toContain(id);
  for (const name of [kekEntryName(id), auditKeyPinEntryName(id)]) {
    const stored = await world.keyStore.get(name);
    expect(stored.ok && stored.value !== null).toBe(keychain);
  }
}

/** A keychain whose read of the audit-key pin fails (denied, or locked), and nothing else. */
const pinUnreadable = ({ world, id }: Created): KeyStorePort => ({
  ...world.keyStore,
  get: (name) =>
    name === auditKeyPinEntryName(id)
      ? Promise.resolve(err(aaError("INTERNAL_UNEXPECTED", "synthetic denied read")))
      : world.keyStore.get(name),
});

/** The engagement's audit actions, in order, read with the data key. */
async function auditActions({ world, id }: Created): Promise<string[]> {
  const deps = { ...world, clock: systemClock, prompter: nonInteractivePrompter, warn: () => {} };
  const opened = await openEngagement(world.dataRoot, id, "any", deps);
  if (!opened.ok) throw new Error(opened.error.message);
  const { store } = opened.value;
  const actions: string[] = [];
  for (const row of unwrap(store.sealedRows(AUDIT_TABLE, "seq"))) {
    const entry = unwrap(await store.get(AUDIT_TABLE, String(row.id)));
    actions.push(entry?.action ?? "missing");
  }
  unwrap(await closeEngagement(opened.value, "exit"));
  return actions;
}

describe("a passphrase-less aa destroy re-run", () => {
  test("a self-signed record next to a live headless engagement erases nothing", async () => {
    const engagement = await created({ keychain: false });
    const { id, destroy, manifest, recordFile, publicKeyArgs, report } = engagement;
    await Bun.write(recordFile, await forgedRecord(id));
    const intact = await Bun.file(manifest).text();
    // A manifest that merely does not parse: the load error stands, with the key or without.
    await Bun.write(manifest, "garbage = [\n");
    for (const args of [[], publicKeyArgs]) {
      const refused = await destroy({ env: {} }, args);
      expect(jsonErrorCode(refused)).toBe("SECURITY_REFUSED");
      expect(refused.stdout).toContain("engagement.toml is malformed");
    }
    // The manifest set aside: nothing pinned and no --public-key, so the record proves nothing.
    await Bun.write(manifest, intact);
    await rename(manifest, join(report.path, SET_ASIDE));
    const noKey = await destroy({ env: {} });
    expect(jsonErrorCode(noKey)).toBe("USER_INVALID_ARGUMENT");
    expect(noKey.stdout).toContain(NEEDS_KEY);
    const withKey = await destroy({ env: {} }, publicKeyArgs);
    expect(jsonErrorCode(withKey)).toBe("SECURITY_TAMPER_DETECTED");
    expect(withKey.stdout).toContain(OTHER_KEY);
    await untouched(engagement, false);
    await rename(join(report.path, SET_ASIDE), manifest);
    expect((await engagement.world.run(["unlock", "--engagement", id, "--json"])).code).toBe(0);
  });

  test("a pin that cannot be read stops it, even with a genuine record", async () => {
    const engagement = await created();
    const { destroy, recordFile, id, publicKeyArgs, gone } = engagement;
    await stoppedAfterOverwrite(engagement);
    const kept = await Bun.file(recordFile).text();
    const keyStore = pinUnreadable(engagement);
    for (const args of [[], publicKeyArgs]) {
      const refused = await destroy({ env: {}, keyStore }, args);
      expect(jsonErrorCode(refused)).toBe("SECURITY_REFUSED");
      expect(refused.stdout).toContain("could not be read");
    }
    // A forged record behind the failing read is refused the same way, and erases nothing.
    await Bun.write(recordFile, await forgedRecord(id));
    expect(jsonErrorCode(await destroy({ env: {}, keyStore }))).toBe("SECURITY_REFUSED");
    expect(await engagementFolders(engagement.world.dataRoot)).toEqual([id]);
    expect((await engagement.world.keyStore.get(auditKeyPinEntryName(id))).ok).toBe(true);
    // With the pin readable again, the genuine record finishes the erase.
    await Bun.write(recordFile, kept);
    expect((await destroy({ env: {} })).code).toBe(0);
    await gone();
  });

  test("a genuine interrupted destroy on a headless machine finishes with --public-key", async () => {
    const engagement = await created({ keychain: false });
    const { destroy, publicKeyArgs, record } = engagement;
    await stoppedAfterOverwrite(engagement);
    const kept = await record();
    if (kept === null) throw new Error("no valid record was kept");
    const noKey = await destroy({ env: {} });
    expect(jsonErrorCode(noKey)).toBe("USER_INVALID_ARGUMENT");
    expect(noKey.stdout).toContain(NEEDS_KEY);
    const badKey = await destroy({ env: {} }, ["--public-key", "not a key"]);
    expect(badKey.stdout).toContain("--public-key: expected");
    const finished = await destroy({ env: {} }, publicKeyArgs);
    expect(finished.code).toBe(0);
    expect(DestroyReport.parse(JSON.parse(finished.stdout)).record).toEqual(kept);
    expect(await engagementFolders(engagement.world.dataRoot)).toEqual([]);
  });

  test("a manifest that does not parse is not erased, even next to a genuine record", async () => {
    const engagement = await created();
    const { destroy, manifest, gone } = engagement;
    await stoppedAfterOverwrite(engagement);
    await Bun.write(manifest, "garbage = [\n");
    const refused = await destroy({ env: {} });
    expect(jsonErrorCode(refused)).toBe("SECURITY_REFUSED");
    expect(await engagementFolders(engagement.world.dataRoot)).toEqual([engagement.id]);
    // An all-zero manifest is one an earlier destroy overwrote: that is finished.
    await Bun.write(manifest, new Uint8Array(32));
    expect((await destroy({ env: {} })).code).toBe(0);
    await gone();
  });

  test("a --public-key that is not the engagement's is refused before anything is written", async () => {
    const engagement = await created();
    const other = await engagement.world.init();
    const refused = await engagement.destroy({}, ["--public-key", other.auditPublicKey]);
    expect(jsonErrorCode(refused)).toBe("USER_INVALID_ARGUMENT");
    expect(await Bun.file(engagement.recordFile).exists()).toBe(false);
    await untouched(engagement, true);
  });
});

describe("a destruction record kept next to a live engagement", () => {
  test("one that cannot be withdrawn is reported, and the next unlock removes it, audited", async () => {
    const engagement = await created();
    const { destroy, recordFile, id, world } = engagement;
    const realRename = fsp.rename;
    const realRm = fsp.rm;
    spyOn(fsp, "rename").mockImplementation((from, to) =>
      String(to).endsWith(SET_ASIDE) ? failing("EPERM") : realRename(from, to),
    );
    spyOn(fsp, "rm").mockImplementation((path, options) =>
      String(path) === recordFile ? failing("EPERM") : realRm(path, options),
    );
    const stopped = await destroy();
    mock.restore();
    expect(stopped.code).toBe(3);
    expect(stopped.stdout).toContain("the destruction record could not be withdrawn");
    expect(stopped.stdout).not.toContain("so the record was withdrawn");
    expect(await engagement.record()).not.toBeNull();
    const unlocked = await world.run(["unlock", "--engagement", id, "--json"]);
    // The KEK went before the set-aside failed, so the passphrase unlocks it.
    expect(UnlockReport.parse(JSON.parse(unlocked.stdout)).via).toBe("passphrase");
    expect(await Bun.file(recordFile).exists()).toBe(false);
    expect(await auditActions(engagement)).toEqual([
      "engagement.created",
      "engagement.locked",
      "engagement.unlocked",
      "destroy.record_removed",
      "engagement.locked",
      "engagement.unlocked",
    ]);
  });

  test("one that cannot be removed stops the unlock", async () => {
    const engagement = await created();
    const { recordFile, id, world } = engagement;
    await Bun.write(recordFile, await forgedRecord(id));
    const realRm = fsp.rm;
    spyOn(fsp, "rm").mockImplementation((path, options) =>
      String(path) === recordFile ? failing("EPERM") : realRm(path, options),
    );
    const refused = await world.run(["unlock", "--engagement", id, "--json"]);
    mock.restore();
    expect(refused.code).toBe(3);
    expect(refused.stdout).toContain("could not be removed");
    expect(await Bun.file(recordFile).exists()).toBe(true);
    expect((await world.run(["unlock", "--engagement", id, "--json"])).code).toBe(0);
    expect(await Bun.file(recordFile).exists()).toBe(false);
  });
});
