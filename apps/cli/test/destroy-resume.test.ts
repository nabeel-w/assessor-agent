import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import * as fsp from "node:fs/promises";
import { join } from "node:path";
import { checkDestructionRecord } from "@aa/audit";
import { aaError, DestroyReport, err, type KeyStorePort, UnlockReport } from "@aa/core";
import { auditKeyPinEntryName, kekEntryName } from "@aa/crypto";
import { readDestructionRecord } from "@aa/store";
import { engagementFolders, jsonErrorCode, newWorld } from "./engagement-support.ts";

/**
 * `aa destroy` past its point of no return (review of #108, B1): setting `engagement.toml` aside.
 * Before it, a failure withdraws the record and the manifest is untouched; after it, the record
 * is never withdrawn, and a re-run finishes from what is left, checking the kept record first.
 */

const SET_ASIDE = "engagement.toml.destroying";
const UNFINISHED = "erasing it did not finish: run aa destroy again";

const failing = (code: string) => Promise.reject(Object.assign(new Error("synthetic"), { code }));

afterEach(() => {
  mock.restore();
});

/** A new engagement, `aa destroy --json` on it, and what is on disk and in the keychain. */
async function created(options: { keychain?: boolean } = {}) {
  const world = await newWorld(options);
  const report = await world.init();
  const id = report.engagementId;
  const destroy = (overrides = {}, args: readonly string[] = []) =>
    world.run(["destroy", "--engagement", id, "--yes", "--json", ...args], overrides);
  const manifest = join(report.path, "engagement.toml");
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
  return { world, report, id, destroy, manifest, record, gone };
}

/** Destroys with the unlink of the set-aside manifest failing, as `chattr +a` makes it. */
async function stoppedAfterOverwrite(engagement: Awaited<ReturnType<typeof created>>) {
  const realRm = fsp.rm;
  spyOn(fsp, "rm").mockImplementation((path, options) =>
    String(path).endsWith(SET_ASIDE) ? failing("EPERM") : realRm(path, options),
  );
  const result = await engagement.destroy();
  mock.restore();
  return result;
}

describe("aa destroy past its point of no return", () => {
  test("an unlink that fails after the overwrite keeps the record, and a re-run finishes", async () => {
    const engagement = await created();
    const { report, destroy, record, gone, manifest } = engagement;
    const stopped = await stoppedAfterOverwrite(engagement);
    expect(stopped.code).toBe(3);
    expect(stopped.stdout).toContain(UNFINISHED);
    const kept = await record();
    if (kept === null) throw new Error("no valid record was kept");
    const setAside = await Bun.file(join(report.path, SET_ASIDE)).bytes();
    expect(setAside.length).toBeGreaterThan(0);
    expect(setAside.every((byte) => byte === 0)).toBe(true);
    expect(await Bun.file(manifest).exists()).toBe(false);
    // No passphrase is needed to finish: the keys are already erased.
    const again = await destroy({ env: {} });
    expect(again.code).toBe(0);
    expect(DestroyReport.parse(JSON.parse(again.stdout)).record).toEqual(kept);
    await gone();
  });

  test("a manifest zeroed in place by a crash before its unlink is finished by a re-run", async () => {
    const engagement = await created();
    const { report, destroy, record, manifest, gone } = engagement;
    await stoppedAfterOverwrite(engagement);
    const kept = await record();
    if (kept === null) throw new Error("no valid record was kept");
    // The layout of a crash between the zero-fill and the unlink, with no set-aside step.
    await fsp.rename(join(report.path, SET_ASIDE), manifest);
    const again = await destroy({ env: {} });
    expect(again.code).toBe(0);
    expect(DestroyReport.parse(JSON.parse(again.stdout)).record).toEqual(kept);
    await gone();
  });

  test("a broken manifest with no record kept is still refused, and nothing is removed", async () => {
    const { world, id, destroy, manifest } = await created();
    await Bun.write(manifest, new Uint8Array(64));
    const result = await destroy({ env: {} });
    expect(jsonErrorCode(result)).toBe("SECURITY_REFUSED");
    expect(await engagementFolders(world.dataRoot)).toEqual([id]);
  });

  test("a KEK already deleted from the keychain does not stop it", async () => {
    const { world, id, destroy, gone } = await created();
    expect(await world.keyStore.delete(kekEntryName(id))).toEqual({ ok: true, value: true });
    expect((await destroy()).code).toBe(0);
    await gone();
  });

  test("a manifest that cannot be set aside withdraws the record; the passphrase still unlocks", async () => {
    const { world, id, destroy, manifest, record } = await created();
    const before = await Bun.file(manifest).text();
    const realRename = fsp.rename;
    spyOn(fsp, "rename").mockImplementation((from, to) =>
      String(to).endsWith(SET_ASIDE) ? failing("EPERM") : realRename(from, to),
    );
    const result = await destroy();
    mock.restore();
    expect(result.code).toBe(3);
    expect(result.stdout).toContain("Not destroyed: engagement.toml could not be set aside");
    expect(await record()).toBeNull();
    expect(await Bun.file(manifest).text()).toBe(before);
    const unlocked = await world.run(["unlock", "--engagement", id, "--json"]);
    expect(UnlockReport.parse(JSON.parse(unlocked.stdout)).via).toBe("passphrase");
  });

  test("a pin that cannot be deleted is reported, and a re-run deletes it", async () => {
    const { world, id, destroy, gone } = await created();
    const pinStuck: KeyStorePort = {
      ...world.keyStore,
      delete: (name) =>
        name === auditKeyPinEntryName(id)
          ? Promise.resolve(err(aaError("INTERNAL_UNEXPECTED", "synthetic failure")))
          : world.keyStore.delete(name),
    };
    const stopped = await destroy({ keyStore: pinStuck });
    expect(stopped.code).toBe(3);
    expect(stopped.stdout).toContain(UNFINISHED);
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
    expect((await destroy({ env: {} })).code).toBe(0);
    await gone();
  });

  test("a re-run checks the kept record against the pinned key and the engagement id", async () => {
    for (const keychain of [true, false]) {
      const engagement = await created({ keychain });
      await stoppedAfterOverwrite(engagement);
      // Another engagement's record, signed with its own key: valid, but not this one's.
      const other = await engagement.world.init();
      const otherRun = await engagement.world.run([
        "destroy",
        "--engagement",
        other.engagementId,
        "--yes",
        "--json",
      ]);
      const { recordPath } = DestroyReport.parse(JSON.parse(otherRun.stdout));
      expect(await engagement.record()).not.toBeNull();
      const ourPath = join(engagement.world.dataRoot, "destroyed", `${engagement.id}.json`);
      await Bun.write(ourPath, await Bun.file(recordPath).text());
      const again = await engagement.destroy({ env: {} });
      expect(jsonErrorCode(again)).toBe("SECURITY_TAMPER_DETECTED");
      // With a pin, the key is checked first; with none, only the engagement id can tell.
      expect(again.stdout).toContain(
        keychain ? "signed with a key other than the one given" : "another engagement's",
      );
      expect(await engagementFolders(engagement.world.dataRoot)).toEqual([engagement.id]);
    }
  });
});
