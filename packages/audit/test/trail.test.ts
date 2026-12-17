import { describe, expect, test } from "bun:test";
import { AuditEntry } from "@aa/core";
import { auditTrailJsonl, readAuditTrail } from "#src/index.ts";
import { auditedEngagement, errorCode, openAgain, rawSql, unwrap, verified } from "./support.ts";

describe("reading the whole audit trail", () => {
  test("opens every entry in order, ending at the signed head", async () => {
    const audited = await auditedEngagement(4);
    const trail = unwrap(await readAuditTrail(audited.store, audited.publicKey));
    expect(trail.entries.map((entry) => entry.seq)).toEqual([0, 1, 2, 3]);
    expect(trail.entries[0]?.action).toBe("engagement.created");
    const report = await verified(audited);
    expect(trail.head).toEqual({ entries: 4, head: report.head ?? "" });
    unwrap(await audited.store.close());
  });

  test("as JSON Lines, each line parses back to its entry", async () => {
    const audited = await auditedEngagement(3);
    const { entries } = unwrap(await readAuditTrail(audited.store, audited.publicKey));
    const lines = auditTrailJsonl(entries).split("\n");
    expect(lines.pop()).toBe("");
    expect(lines.map((line) => AuditEntry.parse(JSON.parse(line)))).toEqual([...entries]);
    unwrap(await audited.store.close());
  });

  test("refuses a log checked against another key", async () => {
    const audited = await auditedEngagement(2);
    const other = await auditedEngagement();
    const read = await readAuditTrail(audited.store, other.publicKey);
    expect(errorCode(read)).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await audited.store.close());
    unwrap(await other.store.close());
  });

  test("refuses a log with an entry deleted on disk", async () => {
    const audited = await auditedEngagement(3);
    unwrap(await audited.store.close());
    rawSql(
      audited.databasePath,
      ["DROP TRIGGER audit_log_no_delete"],
      ["DELETE FROM audit_log WHERE seq = 2"],
    );
    const { store } = await openAgain(audited);
    expect(errorCode(await readAuditTrail(store, audited.publicKey))).toBe(
      "SECURITY_TAMPER_DETECTED",
    );
    unwrap(await store.close());
  });
});
