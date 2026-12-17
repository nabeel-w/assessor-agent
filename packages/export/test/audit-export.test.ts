import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readAuditTrail } from "@aa/audit";
import { auditedEngagement, errorCode, unwrap, verified } from "@aa/audit/testing";
import { AuditEntry } from "@aa/core";
import { tempDataRoot } from "@aa/store/testing";
import { exportAuditTrail } from "#src/index.ts";

const exportTo = async (entries = 4) => {
  const audited = await auditedEngagement(entries);
  const out = join(await tempDataRoot(), "trail.jsonl");
  const input = { store: audited.store, log: audited.log, publicKey: audited.publicKey, out };
  return { audited, out, input };
};

describe("exporting the audit trail", () => {
  test("writes every entry, decrypted, one a line, up to the signed head", async () => {
    const { audited, out, input } = await exportTo();
    const report = unwrap(await exportAuditTrail(input));
    const lines = (await Bun.file(out).text()).trimEnd().split("\n");
    const entries = lines.map((line) => AuditEntry.parse(JSON.parse(line)));
    expect(entries.map((entry) => entry.seq)).toEqual([0, 1, 2, 3]);
    expect(entries[0]).toMatchObject({ actor: "assessor", action: "engagement.created" });
    expect(report).toMatchObject({ engagementId: audited.engagementId, entries: 4 });
    const after = await verified(audited);
    expect(after.entries).toBe(5);
    unwrap(await audited.store.close());
  });

  test("the file is readable by its owner only", async () => {
    const { audited, out, input } = await exportTo();
    unwrap(await exportAuditTrail(input));
    if (process.platform !== "win32") {
      expect((await Bun.file(out).stat()).mode & 0o777).toBe(0o600);
    }
    unwrap(await audited.store.close());
  });

  test("records audit.exported with the count, never the path", async () => {
    const { audited, input } = await exportTo(2);
    unwrap(await exportAuditTrail(input));
    const trail = unwrap(await readAuditTrail(audited.store, audited.publicKey));
    expect(trail.entries.at(-1)).toMatchObject({
      action: "audit.exported",
      payload: { entries: 2 },
    });
    unwrap(await audited.store.close());
  });

  test("never writes over a file that is there, and records nothing then", async () => {
    const { audited, out, input } = await exportTo();
    await Bun.write(out, "the assessor's own file");
    expect(errorCode(await exportAuditTrail(input))).toBe("USER_CONFLICT");
    expect(await Bun.file(out).text()).toBe("the assessor's own file");
    expect((await verified(audited)).entries).toBe(4);
    unwrap(await audited.store.close());
  });
});
