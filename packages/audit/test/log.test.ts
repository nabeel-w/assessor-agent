import { describe, expect, test } from "bun:test";
import { AUDIT_TABLE } from "@aa/store";
import { openAuditLog, verifyAuditLog } from "#src/index.ts";
import {
  auditedEngagement,
  CREATED,
  errorCode,
  laterEvent,
  openAgain,
  rawSql,
  unwrap,
} from "./support.ts";

const verified = async (audited: { dataRoot: string; engagementId: string }) =>
  unwrap(await verifyAuditLog(audited.dataRoot, audited.engagementId));

describe("appending to the audit log", () => {
  test("links each entry to the one before and signs every new head", async () => {
    const audited = await auditedEngagement();
    const second = unwrap(await audited.log.append("system", laterEvent(1)));
    const third = unwrap(await audited.log.append("system", laterEvent(2)));
    expect([second.entries, third.entries]).toEqual([2, 3]);
    expect(third.head).not.toBe(second.head);
    const report = await verified(audited);
    expect(report).toMatchObject({ status: "intact", entries: 3, signedEntries: 3, problem: null });
    expect(report.head).toBe(third.head);
    unwrap(await audited.store.close());
  });

  test("starts every log with the engagement's creation", async () => {
    const audited = await auditedEngagement(0);
    expect(errorCode(await audited.log.append("system", laterEvent(1)))).toBe(
      "USER_INVALID_ARGUMENT",
    );
    expect(unwrap(await audited.log.append("assessor", CREATED)).entries).toBe(1);
    unwrap(await audited.store.close());
  });

  test("refuses an event or an actor that does not match its schema", async () => {
    const audited = await auditedEngagement();
    const bad: unknown[] = [
      { action: "engagement.locked", payload: { reason: "idle", passphrase: "x" } },
      { action: "engagement.locked", payload: { reason: "forgot" } },
      { action: "model.called", payload: {} },
    ];
    for (const event of bad) {
      expect(errorCode(await audited.log.append("system", event as typeof CREATED))).toBe(
        "USER_INVALID_ARGUMENT",
      );
    }
    expect(errorCode(await audited.log.append("model" as "agent", laterEvent(1)))).toBe(
      "USER_INVALID_ARGUMENT",
    );
    expect(await verified(audited)).toMatchObject({ status: "intact", entries: 1 });
    unwrap(await audited.store.close());
  });

  test("never keeps a secret: secret-shaped text is redacted before it is sealed", async () => {
    const audited = await auditedEngagement(0);
    const name = "Synthetic sk-test-PLANTED-audit-0000000000 Pty Ltd";
    const event = { ...CREATED, payload: { ...CREATED.payload, name } } as typeof CREATED;
    unwrap(await audited.log.append("assessor", event));
    const [row] = unwrap(audited.store.sealedRows(AUDIT_TABLE, "seq"));
    const entry = unwrap(await audited.store.get(AUDIT_TABLE, String(row?.id)));
    expect(entry?.payload).toEqual({ ...CREATED.payload, name: "Synthetic [redacted] Pty Ltd" });
    unwrap(await audited.store.close());
    for (const file of [audited.databasePath, audited.sealPath]) {
      expect(await Bun.file(file).text()).not.toContain("PLANTED");
    }
  });

  test("runs concurrent appends one at a time, in call order", async () => {
    const audited = await auditedEngagement();
    const heads = await Promise.all(
      Array.from({ length: 12 }, (_, n) => audited.log.append("system", laterEvent(n + 1))),
    );
    expect(heads.map((head) => unwrap(head).entries)).toEqual(
      Array.from({ length: 12 }, (_, n) => n + 2),
    );
    expect(await verified(audited)).toMatchObject({ status: "intact", entries: 13 });
    unwrap(await audited.store.close());
  });

  test("is refused once the session locks", async () => {
    const audited = await auditedEngagement();
    unwrap(audited.session.lock());
    expect(errorCode(await audited.log.append("system", laterEvent(1)))).toBe(
      "USER_ENGAGEMENT_LOCKED",
    );
    expect(errorCode(await audited.reopen())).toBe("USER_ENGAGEMENT_LOCKED");
    unwrap(await audited.store.close());
  });
});

describe("opening the audit log again", () => {
  test("continues the same chain", async () => {
    const audited = await auditedEngagement(3);
    const again = unwrap(await audited.reopen());
    expect(unwrap(await again.append("system", laterEvent(3))).entries).toBe(4);
    expect(await verified(audited)).toMatchObject({ status: "intact", entries: 4 });
    unwrap(await audited.store.close());
  });

  test("signs entries a crash left after the signed head, and records that it did", async () => {
    const audited = await auditedEngagement(2);
    const earlierSeal = await Bun.file(audited.sealPath).text();
    unwrap(await audited.log.append("system", laterEvent(2)));
    // As if the process died after writing the row and before writing the seal.
    await Bun.write(audited.sealPath, earlierSeal);
    expect((await verified(audited)).problem).toEqual({ kind: "unsigned_entries", seq: 2 });
    unwrap(await audited.reopen());
    const after = await verified(audited);
    expect(after).toMatchObject({ status: "intact", entries: 4, signedEntries: 4 });
    const rows = unwrap(audited.store.sealedRows(AUDIT_TABLE, "seq"));
    const last = unwrap(await audited.store.get(AUDIT_TABLE, String(rows.at(-1)?.id)));
    expect(last).toMatchObject({ action: "audit.resealed", payload: { entries: 1 } });
    unwrap(await audited.store.close());
  });

  test("signs a log whose seal is missing, after authenticating every entry", async () => {
    const audited = await auditedEngagement(2);
    await Bun.file(audited.sealPath).delete();
    expect((await verified(audited)).problem).toEqual({ kind: "seal_missing", seq: null });
    unwrap(await audited.reopen());
    expect(await verified(audited)).toMatchObject({ status: "intact", entries: 3 });
    unwrap(await audited.store.close());
  });

  test("refuses a tampered log", async () => {
    const audited = await auditedEngagement(3);
    unwrap(await audited.store.close());
    rawSql(
      audited.databasePath,
      ["DROP TRIGGER audit_log_no_update"],
      ["UPDATE audit_log SET actor = 'agent' WHERE seq = 1"],
    );
    const { store, log } = await openAgain(audited);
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
    expect(errorCode(log)).toBe("SECURITY_DECRYPT_FAILED");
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
