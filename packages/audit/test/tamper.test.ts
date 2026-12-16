import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { cp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AuditProblemKind, AuditVerifyReport } from "@aa/core";
import { createAuditSigningKey } from "@aa/crypto";
import { openSealedReader, type SealedRow } from "@aa/store";
import { AUDIT_TABLE } from "@aa/store/audit";
import { tempDataRoot } from "@aa/store/testing";
import { entryHash } from "#src/chain.ts";
import { verifyAuditLog } from "#src/index.ts";
import { sealText, signSeal } from "#src/seal.ts";
import { type AuditedEngagement, auditedEngagement, rawSql, unwrap } from "./support.ts";

/**
 * The P1-T5 acceptance criteria: editing, deleting or reordering any entry is detected, and verify
 * runs offline with only the public key. Each case edits a copy of one closed engagement on disk,
 * the way someone with write access to the data folder could, then verifies it with no key.
 */
const ENTRIES = 5;

/** The closed engagements every case copies, made once on first use, in one shared folder. */
let made: Promise<{ original: AuditedEngagement; other: AuditedEngagement }> | undefined;
const shared = mkdtempSync(join(tmpdir(), "aa-audit-tamper-"));
afterAll(() => rm(shared, { recursive: true, force: true }));
const engagements = () => {
  made ??= (async () => {
    const original = await auditedEngagement(ENTRIES, shared);
    const other = await auditedEngagement(2, shared);
    unwrap(await original.store.close());
    unwrap(await other.store.close());
    return { original, other };
  })();
  return made;
};

/** A copy of the original engagement's folder in a new data root. */
async function copy() {
  const { original } = await engagements();
  const dataRoot = await tempDataRoot();
  const folder = join(dataRoot, "engagements", original.engagementId);
  await cp(join(original.dataRoot, "engagements", original.engagementId), folder, {
    recursive: true,
  });
  return {
    dataRoot,
    engagementId: original.engagementId,
    database: join(folder, "db.sqlite"),
    seal: join(folder, "audit", "seal.json"),
    /** Verifies with the engagement's public key pinned, or with none when given null. */
    verify: async (pin: Uint8Array | null = original.publicKey) =>
      unwrap(
        await verifyAuditLog(dataRoot, original.engagementId, { publicKey: pin ?? undefined }),
      ),
  };
}

const UNLOCK = ["DROP TRIGGER audit_log_no_update"] as const;
const UNDELETE = ["DROP TRIGGER audit_log_no_delete"] as const;

function expectProblem(report: AuditVerifyReport, kind: AuditProblemKind, seq: number | null) {
  expect(report.status).toBe("tampered");
  expect(report.problem).toEqual({ kind, seq });
}

test("the untouched copy verifies, pinned and unpinned", async () => {
  const copied = await copy();
  const pinned = await copied.verify();
  expect(pinned).toMatchObject({ status: "intact", entries: ENTRIES, pinned: true, problem: null });
  const unpinned = await copied.verify(null);
  expect(unpinned).toMatchObject({ status: "consistent", pinned: false, problem: null });
  expect(unpinned.publicKeyFingerprint).toBe(pinned.publicKeyFingerprint);
});

describe("an edited entry is detected", () => {
  test.each([
    ["the sealed payload of a middle entry", "payload = randomblob(length(payload))", 2, 3],
    ["the sealed action of a middle entry", "action = randomblob(length(action))", 1, 2],
    ["the sealed actor of a middle entry", "actor = randomblob(length(actor))", 2, 3],
    ["the sealed time of a middle entry", "at = randomblob(length(at))", 3, 4],
    ["the id of a middle entry", `id = '${Bun.randomUUIDv7()}'`, 1, 2],
  ])("%s", async (_, set, seq, brokenAt) => {
    const copied = await copy();
    rawSql(copied.database, UNLOCK, [`UPDATE audit_log SET ${set} WHERE seq = ${seq}`]);
    expectProblem(await copied.verify(), "chain_broken", brokenAt);
    expectProblem(await copied.verify(null), "chain_broken", brokenAt);
  });

  test.each(["at", "actor", "action", "payload"])(
    "a sealed %s swapped for another entry's, which the data key would open",
    async (column) => {
      const copied = await copy();
      rawSql(copied.database, UNLOCK, [
        `UPDATE audit_log SET ${column} = (SELECT ${column} FROM audit_log WHERE seq = 3)
         WHERE seq = 1`,
      ]);
      expectProblem(await copied.verify(), "chain_broken", 2);
    },
  );

  test("the sealed payload of the last entry", async () => {
    const copied = await copy();
    const last = ENTRIES - 1;
    rawSql(copied.database, UNLOCK, [
      `UPDATE audit_log SET payload = randomblob(length(payload)) WHERE seq = ${last}`,
    ]);
    expectProblem(await copied.verify(), "head_mismatch", last);
  });

  test("the first entry's action, swapped for a later entry's", async () => {
    const copied = await copy();
    rawSql(copied.database, UNLOCK, [
      "UPDATE audit_log SET action = (SELECT action FROM audit_log WHERE seq = 2) WHERE seq = 0",
    ]);
    expectProblem(await copied.verify(), "chain_broken", 1);
  });

  test("a sealed column that is not bytes", async () => {
    const copied = await copy();
    // STRICT tables refuse text in a BLOB column, so the editor must rebuild the table.
    rawSql(
      copied.database,
      ["ALTER TABLE audit_log RENAME TO audit_old"],
      ["CREATE TABLE audit_log (id, seq, prev_hash, at, actor, action, payload)"],
      ["INSERT INTO audit_log SELECT * FROM audit_old"],
      ["UPDATE audit_log SET action = 'engagement.locked' WHERE seq = 2"],
    );
    expectProblem(await copied.verify(), "entry_malformed", 2);
  });

  test("a chain link that is not a hash", async () => {
    const copied = await copy();
    rawSql(copied.database, UNLOCK, ["UPDATE audit_log SET prev_hash = 'zz' WHERE seq = 2"]);
    expectProblem(await copied.verify(), "entry_malformed", 2);
  });

  test("an edit with every later link recomputed is still caught at the signed head", async () => {
    const copied = await copy();
    rawSql(copied.database, UNLOCK, [
      "UPDATE audit_log SET payload = randomblob(length(payload)) WHERE seq = 2",
    ]);
    // The chain needs no key, so anyone can recompute it; only the signed head stops this.
    for (let seq = 3; seq < ENTRIES; seq++) {
      const reader = unwrap(openSealedReader(copied.dataRoot, copied.engagementId));
      const rows = unwrap(reader.sealedRows(AUDIT_TABLE, "seq"));
      reader.close();
      const previous = entryHash(copied.engagementId, rows[seq - 1] as SealedRow);
      rawSql(copied.database, [
        `UPDATE audit_log SET prev_hash = $prev WHERE seq = ${seq}`,
        { $prev: String(previous?.toHex()) },
      ]);
    }
    expectProblem(await copied.verify(), "head_mismatch", ENTRIES - 1);
  });
});

describe("a deleted entry is detected", () => {
  test("in the middle", async () => {
    const copied = await copy();
    rawSql(copied.database, UNDELETE, ["DELETE FROM audit_log WHERE seq = 2"]);
    expectProblem(await copied.verify(), "sequence_gap", 2);
  });

  test("at the end (truncation)", async () => {
    const copied = await copy();
    rawSql(copied.database, UNDELETE, [`DELETE FROM audit_log WHERE seq >= ${ENTRIES - 2}`]);
    expectProblem(await copied.verify(), "truncated", ENTRIES - 2);
  });

  test("every entry", async () => {
    const copied = await copy();
    rawSql(copied.database, UNDELETE, ["DELETE FROM audit_log"]);
    expectProblem(await copied.verify(), "truncated", 0);
  });

  test("the middle one, with the later ones renumbered to close the gap", async () => {
    const copied = await copy();
    rawSql(
      copied.database,
      UNDELETE,
      UNLOCK,
      ["DELETE FROM audit_log WHERE seq = 1"],
      ["UPDATE audit_log SET seq = seq - 1 WHERE seq > 1"],
    );
    expectProblem(await copied.verify(), "chain_broken", 1);
  });
});

describe("a reordered or replayed entry is detected", () => {
  test("two entries swapped by sequence number", async () => {
    const copied = await copy();
    rawSql(
      copied.database,
      UNLOCK,
      ["UPDATE audit_log SET seq = 100 WHERE seq = 1"],
      ["UPDATE audit_log SET seq = 1 WHERE seq = 2"],
      ["UPDATE audit_log SET seq = 2 WHERE seq = 100"],
    );
    expectProblem(await copied.verify(), "chain_broken", 1);
  });

  test("an old entry replayed at the end", async () => {
    const copied = await copy();
    rawSql(copied.database, [
      `INSERT INTO audit_log SELECT $id, ${ENTRIES}, prev_hash, at, actor, action, payload
       FROM audit_log WHERE seq = 1`,
      { $id: Bun.randomUUIDv7() },
    ]);
    expectProblem(await copied.verify(), "chain_broken", ENTRIES);
  });

  test("an older seal put back over a longer chain", async () => {
    const copied = await copy();
    const older = await auditedEngagement(2);
    const earlier = await Bun.file(older.sealPath).text();
    unwrap(
      await older.log.append("system", {
        action: "engagement.locked",
        payload: { reason: "idle" },
      }),
    );
    await Bun.write(older.sealPath, earlier);
    const report = unwrap(
      await verifyAuditLog(older.dataRoot, older.engagementId, { publicKey: older.publicKey }),
    );
    expectProblem(report, "unsigned_entries", 2);
    unwrap(await older.store.close());
    expect((await copied.verify()).status).toBe("intact");
  });
});

describe("a changed seal is detected", () => {
  const editSeal = async (edit: (seal: Record<string, unknown>) => unknown) => {
    const copied = await copy();
    const seal = JSON.parse(await Bun.file(copied.seal).text()) as Record<string, unknown>;
    await Bun.write(copied.seal, JSON.stringify(edit(seal)));
    return copied;
  };

  test.each([
    ["a lower count", (seal: Record<string, unknown>) => ({ ...seal, entries: 2 })],
    ["another head", (seal: Record<string, unknown>) => ({ ...seal, head: "0".repeat(64) })],
    ["another time", (seal: Record<string, unknown>) => ({ ...seal, at: "2027-01-01T00:00:00Z" })],
  ])("%s, without a new signature", async (_, edit) => {
    expectProblem(await (await editSeal(edit)).verify(), "signature_invalid", null);
  });

  test("a seal that is not one", async () => {
    for (const text of ["", "{}", "not json", "x".repeat(20_000)]) {
      const copied = await copy();
      await Bun.write(copied.seal, text);
      expectProblem(await copied.verify(), "seal_malformed", null);
    }
  });

  test("a removed seal", async () => {
    const copied = await copy();
    await Bun.file(copied.seal).delete();
    expectProblem(await copied.verify(), "seal_missing", null);
  });

  test("another engagement's seal", async () => {
    const copied = await copy();
    await cp((await engagements()).other.sealPath, copied.seal);
    expectProblem(await copied.verify(), "seal_other_engagement", null);
  });

  test("a head signed again with another key: only the pinned public key catches it", async () => {
    const copied = await copy();
    const { original, other } = await engagements();
    const current = JSON.parse(await Bun.file(copied.seal).text());
    const forger = unwrap(
      await createAuditSigningKey(unwrap(other.session.rootKey()), original.engagementId),
    );
    const forged = unwrap(await signSeal(forger.signer, current));
    await Bun.write(copied.seal, sealText(forged));
    expect((await copied.verify(null)).status).toBe("consistent");
    expectProblem(await copied.verify(), "public_key_mismatch", null);
  });
});
