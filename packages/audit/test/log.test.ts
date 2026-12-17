import { describe, expect, test } from "bun:test";
import { sha256Of } from "@aa/crypto";
import { ENGAGEMENT_TABLE } from "@aa/store";
import { AUDIT_TABLE } from "@aa/store/audit";
import { createAuditLog, type GenesisAuditEvent } from "#src/index.ts";
import {
  auditedEngagement,
  blockSealWrites,
  CREATED,
  errorCode,
  laterEvent,
  type NewEngagement,
  newEngagement,
  unwrap,
  verified,
} from "./support.ts";

const create = (engagement: NewEngagement, genesis = CREATED) =>
  createAuditLog({ ...engagement, actor: "assessor", genesis });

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
    const audited = await newEngagement();
    const name = "Synthetic sk-test-PLANTED-audit-0000000000 Pty Ltd";
    unwrap(await create(audited, { ...CREATED, payload: { ...CREATED.payload, name } }));
    const [row] = unwrap(audited.store.sealedRows(AUDIT_TABLE, "seq"));
    const entry = unwrap(await audited.store.get(AUDIT_TABLE, String(row?.id)));
    expect(entry?.payload).toEqual({ ...CREATED.payload, name: "Synthetic [redacted] Pty Ltd" });
    unwrap(await audited.store.close());
    for (const file of [audited.databasePath, audited.sealPath]) {
      expect(await Bun.file(file).text()).not.toContain("PLANTED");
    }
  });

  test("redacts a real recovery code but keeps other hex, such as a digest and a year", async () => {
    const key = new Uint8Array(32).fill(0x5a);
    const hex = `${key.toHex()}${sha256Of(key).slice(0, 2).toHex()}`.toUpperCase();
    const code = hex.match(/.{4}/g)?.join("-") ?? "";
    const kept = `sha256 ${"ab".repeat(32)} 2026`;
    const names = [
      `Synthetic ${code}`,
      `Synthetic ${code.toLowerCase().replaceAll("-", " ")}`,
      kept,
    ];
    const audited = await auditedEngagement();
    for (const name of names) {
      const payload = {
        name,
        classification: "P",
        ismVersion: "2026.12",
        endpoint: "http://127.0.0.1:8080/v1",
        insecureLan: false,
      } as const;
      unwrap(await audited.log.append("assessor", { action: "engagement.created", payload }));
    }
    const rows = unwrap(audited.store.sealedRows(AUDIT_TABLE, "seq")).slice(1);
    const stored = [];
    for (const row of rows)
      stored.push(unwrap(await audited.store.get(AUDIT_TABLE, String(row.id))));
    const storedNames = stored.map(
      (entry) => (entry?.payload as { name?: string } | undefined)?.name,
    );
    expect(storedNames).toEqual(["Synthetic [redacted]", "Synthetic [redacted]", kept]);
    unwrap(await audited.store.close());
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

  test("signs the head again before the next append when a seal write failed", async () => {
    const audited = await auditedEngagement(2);
    const unblock = await blockSealWrites(audited);
    // The row is written but its seal is not: one entry after the signed head.
    expect(errorCode(await audited.log.append("system", laterEvent(2)))).toBe("INTERNAL_IO");
    // While the seal still cannot be written, nothing more is appended.
    expect(errorCode(await audited.log.append("system", laterEvent(3)))).toBe("INTERNAL_IO");
    expect(unwrap(audited.store.sealedRows(AUDIT_TABLE, "seq"))).toHaveLength(3);
    expect((await verified(audited)).problem).toEqual({ kind: "unsigned_entries", seq: 2 });
    await unblock();
    expect(unwrap(await audited.log.append("system", laterEvent(3))).entries).toBe(4);
    expect(await verified(audited)).toMatchObject({ status: "intact", signedEntries: 4 });
    unwrap(await audited.store.close());
  });
});

describe("starting the audit log", () => {
  test("starts with the engagement's creation and signs it", async () => {
    const engagement = await newEngagement();
    const notGenesis = laterEvent(1) as unknown as GenesisAuditEvent;
    expect(errorCode(await create(engagement, notGenesis))).toBe("USER_INVALID_ARGUMENT");
    expect(await Bun.file(engagement.sealPath).exists()).toBe(false);
    const log = unwrap(await create(engagement));
    expect(unwrap(await log.append("system", laterEvent(1))).entries).toBe(2);
    expect(await verified(engagement)).toMatchObject({ status: "intact", signedEntries: 2 });
    unwrap(await engagement.store.close());
  });

  test("is refused once there is a log: an entry or a seal", async () => {
    const audited = await auditedEngagement(2);
    expect(errorCode(await create(audited))).toBe("USER_CONFLICT");
    await Bun.file(audited.sealPath).delete();
    expect(errorCode(await create(audited))).toBe("USER_CONFLICT");
    const sealOnly = await newEngagement();
    await Bun.write(sealOnly.sealPath, "{}");
    expect(errorCode(await create(sealOnly))).toBe("USER_CONFLICT");
    unwrap(await audited.store.close());
    unwrap(await sealOnly.store.close());
  });

  test("is refused once the engagement row exists: init starts the log first", async () => {
    const engagement = await newEngagement();
    const { name, classification, ismVersion } = CREATED.payload;
    const row = {
      id: engagement.engagementId,
      name,
      classification,
      ismVersion,
      createdAt: "2026-12-15T01:02:03.456Z",
    };
    unwrap(await engagement.store.insert(ENGAGEMENT_TABLE, row));
    expect(errorCode(await create(engagement))).toBe("USER_CONFLICT");
    expect(unwrap(engagement.store.sealedRows(AUDIT_TABLE, "seq"))).toEqual([]);
    unwrap(await engagement.store.close());
  });

  test("a creation whose seal was never written is refused on the next open", async () => {
    const engagement = await newEngagement();
    const unblock = await blockSealWrites(engagement);
    expect(errorCode(await create(engagement))).toBe("INTERNAL_IO");
    await unblock();
    expect(errorCode(await engagement.reopen())).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await engagement.store.close());
  });
});
