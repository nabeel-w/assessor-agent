import { describe, expect, test } from "bun:test";
import { DestructionRecord } from "@aa/core";
import { createAuditSigningKey } from "@aa/crypto";
import { newSession, unwrap } from "@aa/store/testing";
import {
  checkDestructionRecord,
  type DestructionFacts,
  destructionRecordText,
  signDestructionRecord,
} from "#src/index.ts";

async function signer() {
  const session = await newSession();
  const root = unwrap(session.rootKey());
  const made = unwrap(await createAuditSigningKey(root, session.engagementId));
  return { session, signer: made.signer };
}

async function signed() {
  const { session, signer: key } = await signer();
  const facts: DestructionFacts = {
    engagementId: session.engagementId,
    destroyedAt: "2000-01-02T03:04:05.000Z",
    auditStatus: "intact",
    auditEntries: 4,
    auditHead: "01".repeat(32),
  };
  const record = unwrap(await signDestructionRecord(key, facts));
  return { record, publicKey: key.publicKey, facts };
}

const codeOf = async (text: string, publicKey: Uint8Array) => {
  const checked = await checkDestructionRecord(text, publicKey);
  return checked.ok ? "ok" : checked.error.code;
};

describe("destruction records (SR-13)", () => {
  test("a signed record carries the facts and the signer's key, and checks out", async () => {
    const { record, publicKey, facts } = await signed();
    expect(DestructionRecord.parse(record)).toMatchObject({
      ...facts,
      formatVersion: 1,
      publicKey: publicKey.toBase64(),
    });
    const text = destructionRecordText(record);
    expect(text.endsWith("}\n")).toBe(true);
    expect(await checkDestructionRecord(text, publicKey)).toEqual({ ok: true, value: record });
  });

  test("every edited field, another key or a malformed file is tampering", async () => {
    const { record, publicKey } = await signed();
    const edits: Partial<DestructionRecord>[] = [
      { destroyedAt: "2000-01-02T03:04:06.000Z" },
      { auditStatus: "tampered" },
      { auditEntries: 5 },
      { auditHead: null },
      { auditHead: "02".repeat(32) },
      { engagementId: Bun.randomUUIDv7() as DestructionRecord["engagementId"] },
      { signature: new Uint8Array(64).toBase64() },
    ];
    for (const edit of edits) {
      const text = destructionRecordText({ ...record, ...edit });
      expect(await codeOf(text, publicKey)).toBe("SECURITY_TAMPER_DETECTED");
    }
    const other = await signer();
    expect(await codeOf(destructionRecordText(record), other.signer.publicKey)).toBe(
      "SECURITY_TAMPER_DETECTED",
    );
    // A record re-signed by another key and claiming that key fails against the real one.
    const forged = unwrap(
      await signDestructionRecord(other.signer, { ...record, engagementId: record.engagementId }),
    );
    expect(await codeOf(destructionRecordText(forged), publicKey)).toBe("SECURITY_TAMPER_DETECTED");
    for (const text of ["", "{}", "[]", "not json"]) {
      expect(await codeOf(text, publicKey)).toBe("SECURITY_TAMPER_DETECTED");
    }
  });
});
