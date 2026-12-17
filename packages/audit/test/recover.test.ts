import { describe, expect, test } from "bun:test";
import { AuditEntryId } from "@aa/core";
import { openAuditSigningKey } from "@aa/crypto";
import { AUDIT_TABLE, writeAuditSeal } from "@aa/store/audit";
import { entryHash, genesisHash } from "#src/chain.ts";
import { openAuditLog } from "#src/index.ts";
import { sealText, signSeal } from "#src/seal.ts";
import {
  type AuditedEngagement,
  auditedEngagement,
  blockSealWrites,
  CREATED,
  errorCode,
  laterEvent,
  newEngagement,
  openAgain,
  rawSql,
  unwrap,
  verified,
} from "./support.ts";

/**
 * Opening a log again (the next unlock): it continues the chain, signs only the unsigned tail a
 * crash of the writer can leave, and refuses everything else as tampering, a missing seal first.
 */

/** The entries' actions and payloads, oldest first. */
async function entriesOf(audited: AuditedEngagement) {
  const rows = unwrap(audited.store.sealedRows(AUDIT_TABLE, "seq"));
  const entries = [];
  for (const row of rows)
    entries.push(unwrap(await audited.store.get(AUDIT_TABLE, String(row.id))));
  return entries.map((entry) => ({ action: entry?.action, payload: entry?.payload }));
}

/** Appends `events` more entries but keeps the seal as it is now: their seal writes "crashed". */
async function appendUnsigned(audited: AuditedEngagement, events: number) {
  const seal = await Bun.file(audited.sealPath).text();
  const signed = unwrap(audited.store.sealedRows(AUDIT_TABLE, "seq")).length;
  for (let n = 0; n < events; n++) {
    unwrap(await audited.log.append("system", laterEvent(signed + n)));
  }
  await Bun.write(audited.sealPath, seal);
  return (await verified(audited)).head;
}

/** Closes the store, edits the database with raw SQL (triggers dropped first) and reopens. */
async function editAndReopen(audited: AuditedEngagement, ...sql: string[]) {
  unwrap(await audited.store.close());
  rawSql(
    audited.databasePath,
    ["DROP TRIGGER audit_log_no_update"],
    ["DROP TRIGGER audit_log_no_delete"],
    ...sql.map((statement): [string] => [statement]),
  );
  return openAgain(audited);
}

describe("opening the audit log again", () => {
  test("continues the same chain, and gives what the creation recorded", async () => {
    const audited = await auditedEngagement(3);
    expect(audited.log.created).toEqual(CREATED.payload);
    const again = unwrap(await audited.reopen());
    expect(again.created).toEqual(CREATED.payload);
    expect(unwrap(await again.append("system", laterEvent(3))).entries).toBe(4);
    expect(await verified(audited)).toMatchObject({ status: "intact", entries: 4 });
    unwrap(await audited.store.close());
  });

  test("signs the one entry a crash left unsigned, recording the head signed before", async () => {
    const audited = await auditedEngagement(3);
    const before = await appendUnsigned(audited, 1);
    expect((await verified(audited)).problem).toEqual({ kind: "unsigned_entries", seq: 3 });
    unwrap(await audited.reopen());
    expect(await verified(audited)).toMatchObject({ entries: 5, signedEntries: 5, problem: null });
    expect((await entriesOf(audited)).at(-1)).toEqual({
      action: "audit.resealed",
      payload: { entries: 1, signedEntries: 3, signedHead: before },
    });
    unwrap(await audited.store.close());
  });

  test("signs an unsigned entry and the record of a recovery that crashed in turn", async () => {
    const audited = await auditedEngagement(2);
    const before = await appendUnsigned(audited, 1);
    const unblock = await blockSealWrites(audited);
    expect(errorCode(await audited.reopen())).toBe("INTERNAL_IO");
    await unblock();
    expect((await verified(audited)).problem).toEqual({ kind: "unsigned_entries", seq: 2 });
    unwrap(await audited.reopen());
    expect(await verified(audited)).toMatchObject({ entries: 5, signedEntries: 5, problem: null });
    const resealed = (await entriesOf(audited)).slice(3);
    expect(resealed).toEqual([
      { action: "audit.resealed", payload: { entries: 1, signedEntries: 2, signedHead: before } },
      { action: "audit.resealed", payload: { entries: 2, signedEntries: 2, signedHead: before } },
    ]);
    unwrap(await audited.store.close());
  });

  test("checks every recovery record on later opens: one that does not add up is refused", async () => {
    const audited = await auditedEngagement(2);
    await appendUnsigned(audited, 1);
    unwrap(await audited.reopen());
    const again = unwrap(await audited.reopen());
    expect(unwrap(await again.append("system", laterEvent(4))).entries).toBe(5);
    unwrap(await audited.store.close());
    // A writer bug: records whose counts or head do not match the entry they sit at (seq 4).
    const wrong = (head: string) => [
      { entries: 2, signedEntries: 4, signedHead: head },
      { entries: 1, signedEntries: 3, signedHead: head },
    ];
    for (const n of [0, 1]) {
      const bad = await auditedEngagement(4);
      const payload = wrong(String((await verified(bad)).head))[n];
      if (payload === undefined) throw new Error("no such case");
      unwrap(await bad.log.append("system", { action: "audit.resealed", payload }));
      expect(await verified(bad)).toMatchObject({ status: "intact", entries: 5 });
      expect(errorCode(await bad.reopen())).toBe("SECURITY_TAMPER_DETECTED");
      unwrap(await bad.store.close());
    }
  });

  test("refuses two unsigned entries: the writer never leaves more than one", async () => {
    const audited = await auditedEngagement(2);
    await appendUnsigned(audited, 2);
    expect(errorCode(await audited.reopen())).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await audited.store.close());
  });

  test("refuses an entry after a recovery record that is still unsigned", async () => {
    const audited = await auditedEngagement(2);
    const seal = await Bun.file(audited.sealPath).text();
    const unblock = await blockSealWrites(audited);
    expect(errorCode(await audited.log.append("system", laterEvent(2)))).toBe("INTERNAL_IO");
    expect(errorCode(await audited.reopen())).toBe("INTERNAL_IO");
    await unblock();
    // An entry, its recovery record, then another entry, all after the old seal.
    const again = unwrap(await audited.reopen());
    unwrap(await again.append("system", laterEvent(3)));
    await Bun.write(audited.sealPath, seal);
    expect(errorCode(await audited.reopen())).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await audited.store.close());
  });

  test("refuses a log whose seal is missing, even with every entry intact", async () => {
    const audited = await auditedEngagement(2);
    await Bun.file(audited.sealPath).delete();
    expect((await verified(audited)).problem).toEqual({ kind: "seal_missing", seq: null });
    expect(errorCode(await audited.reopen())).toBe("SECURITY_TAMPER_DETECTED");
    expect(await Bun.file(audited.sealPath).exists()).toBe(false);
    unwrap(await audited.store.close());
  });

  test("refuses entries deleted from the end together with the seal (the review's case)", async () => {
    const audited = await auditedEngagement(6);
    await Bun.file(audited.sealPath).delete();
    const { store, log } = await editAndReopen(audited, "DELETE FROM audit_log WHERE seq >= 2");
    expect(errorCode(log)).toBe("SECURITY_TAMPER_DETECTED");
    expect((await verified(audited)).problem).toEqual({ kind: "seal_missing", seq: null });
    expect(unwrap(store.sealedRows(AUDIT_TABLE, "seq"))).toHaveLength(2);
    unwrap(await store.close());
  });

  test("refuses a log emptied of every entry and its seal", async () => {
    const audited = await auditedEngagement(3);
    await Bun.file(audited.sealPath).delete();
    const { store, log } = await editAndReopen(audited, "DELETE FROM audit_log");
    expect(errorCode(log)).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await store.close());
  });

  test("refuses a tampered log", async () => {
    const audited = await auditedEngagement(3);
    const edit =
      "UPDATE audit_log SET actor = (SELECT actor FROM audit_log WHERE seq = 2) WHERE seq = 1";
    const { store, log } = await editAndReopen(audited, edit);
    expect(errorCode(log)).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await store.close());
  });

  test("refuses an entry after the signed head that DK did not write", async () => {
    const audited = await auditedEngagement(2);
    const { head } = await verified(audited);
    unwrap(await audited.store.close());
    // The first entry replayed after the head, linked so that the keyless chain holds.
    rawSql(audited.databasePath, [
      `INSERT INTO audit_log (id, seq, prev_hash, at, actor, action, payload)
       SELECT $id, 2, $prev, at, actor, action, payload FROM audit_log WHERE seq = 0`,
      { $id: Bun.randomUUIDv7(), $prev: String(head) },
    ]);
    expect((await verified(audited)).problem).toEqual({ kind: "unsigned_entries", seq: 2 });
    const { store, log } = await openAgain(audited);
    // DK is proven by the unlock, so a cell it cannot open is tampering, not a wrong passphrase.
    expect(errorCode(log)).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await store.close());
  });

  test("refuses a signed log whose first entry is not the creation, which only DK shows", async () => {
    // A writer bug, signed with the engagement's own key: the keyless check cannot read actions.
    const fresh = await newEngagement();
    const { store, session, signingKey, engagementId } = fresh;
    const signer = unwrap(
      await openAuditSigningKey(unwrap(session.rootKey()), engagementId, signingKey),
    );
    const entry = {
      id: AuditEntryId.generate(),
      seq: 0,
      prevHash: genesisHash(engagementId).toHex(),
      at: "2026-12-16T01:02:03.456Z",
      actor: "system" as const,
      ...laterEvent(1),
    };
    const row = unwrap(await store.insert(AUDIT_TABLE, entry));
    const head = String(entryHash(engagementId, row)?.toHex());
    const seal = { engagementId, entries: 1, head, at: entry.at };
    unwrap(await writeAuditSeal(store, sealText(unwrap(await signSeal(signer, seal)))));
    expect(await verified(fresh)).toMatchObject({ status: "intact", entries: 1 });
    expect(errorCode(await fresh.reopen())).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await store.close());
  });

  test("refuses another engagement's store or signing key", async () => {
    const [a, b] = [await auditedEngagement(), await auditedEngagement()];
    const crossedStore = { store: b.store, session: a.session, signingKey: a.signingKey };
    expect(errorCode(await openAuditLog(crossedStore))).toBe("USER_INVALID_ARGUMENT");
    const crossedKey = { store: a.store, session: a.session, signingKey: b.signingKey };
    expect(errorCode(await openAuditLog(crossedKey))).toBe("SECURITY_DECRYPT_FAILED");
    unwrap(await a.store.close());
    unwrap(await b.store.close());
  });
});
