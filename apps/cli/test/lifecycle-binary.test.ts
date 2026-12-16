import { beforeAll, describe, expect, test } from "bun:test";
import { AuditVerifyReport, DestroyReport, InitReport, LockReport, UnlockReport } from "@aa/core";
import { tempDataRoot } from "@aa/store/testing";
import { BINARY, buildBinary } from "./compiled-binary.ts";
import { engagementFolders, NAME, PASSPHRASE, privateFile } from "./engagement-support.ts";
import { runCommand } from "./run-aa.ts";

beforeAll(buildBinary, 120_000);

/**
 * The compiled binary, with a data root of its own and the passphrase from a private file. The
 * environment holds no session bus, so on Linux the keychain is unavailable and the headless path
 * runs; where a keychain answers anyway, the test accepts it and `aa destroy` clears its entries.
 */
async function binaryWorld() {
  const dataRoot = await tempDataRoot();
  const env = {
    PATH: process.env.PATH,
    AA_DATA_DIR: dataRoot,
    AA_PASSPHRASE_FILE: await privateFile(dataRoot, `${PASSPHRASE}\n`),
  };
  const aa = (...args: string[]) => runCommand([BINARY, ...args], env);
  return { dataRoot, aa };
}

const json = (run: { stdout: string }) => JSON.parse(run.stdout) as unknown;

describe("the compiled binary: aa init, lock, unlock, audit verify and destroy", () => {
  test("takes an engagement through its life with no terminal", async () => {
    const { dataRoot, aa } = await binaryWorld();
    // No ISM release is bundled yet (issue #21), so the release to pin is given.
    const init = await aa("init", "--name", NAME, "--class", "P", "--ism", "2026.12", "--json");
    expect(init.code).toBe(0);
    expect(init.stderr).toContain("AA_PASSPHRASE_FILE");
    const created = InitReport.parse(json(init));
    const id = created.engagementId;

    const locked = await aa("lock", "--engagement", id, "--json");
    expect(LockReport.parse(json(locked)).locked).toBe(true);
    const unlocked = await aa("unlock", "--engagement", id, "--json");
    expect(unlocked.code).toBe(0);
    expect(UnlockReport.parse(json(unlocked)).auditEntries).toBe(4);

    const key = ["--public-key", created.auditPublicKey];
    const verified = await aa("audit", "verify", "--engagement", id, ...key, "--json");
    expect(verified.code).toBe(0);
    expect(AuditVerifyReport.parse(json(verified))).toMatchObject({ status: "intact" });

    const destroyed = await aa("destroy", "--engagement", id, "--yes", "--json");
    expect(destroyed.code).toBe(0);
    expect(DestroyReport.parse(json(destroyed)).record.auditStatus).toBe("intact");
    expect(await engagementFolders(dataRoot)).toEqual([]);
  });

  test("a malformed ISM release is refused at parsing, before anything is made", async () => {
    const { dataRoot, aa } = await binaryWorld();
    const result = await aa("init", "--name", NAME, "--class", "P", "--ism", "2026");
    expect(result.code).toBe(1);
    expect(await engagementFolders(dataRoot)).toEqual([]);
  });
});
