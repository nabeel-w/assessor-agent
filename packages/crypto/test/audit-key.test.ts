import { describe, expect, test } from "bun:test";
import { type AuditSigningKeyRecord, EngagementId } from "@aa/core";
import { createAuditSigningKey, openAuditSigningKey } from "#src/audit-key.ts";
import { generateSigningKeyPair, sign, verify } from "#src/sign.ts";
import { expectErr, flipBit, unwrap, utf8 } from "./support/bytes.ts";
import { randomRoot } from "./support/keys.ts";

async function created() {
  const root = await randomRoot();
  const engagementId = EngagementId.generate();
  const { record, signer } = unwrap(await createAuditSigningKey(root, engagementId));
  return { root, engagementId, record, signer };
}

const message = utf8("a chain head");

describe("the audit signing key", () => {
  test("opens from its record under the same DK and signs what its public key verifies", async () => {
    const { root, engagementId, record, signer } = await created();
    const opened = unwrap(await openAuditSigningKey(root, engagementId, record));
    expect(opened.publicKey.toBase64()).toBe(record.publicKey);
    expect(signer.publicKey).toEqual(opened.publicKey);
    const signature = unwrap(await sign(opened.key, message));
    unwrap(await verify(signer.verifyKey, message, signature));
  });

  test("keeps no key material in clear: the record holds only the public key and a sealed seed", async () => {
    const { record } = await created();
    expect(Object.keys(record).sort()).toEqual(["formatVersion", "publicKey", "sealed"]);
    expect(Uint8Array.fromBase64(record.sealed).byteLength).toBe(1 + 12 + 32 + 16);
  });

  test("does not open under another DK or for another engagement", async () => {
    const { engagementId, record } = await created();
    expectErr(
      await openAuditSigningKey(await randomRoot(), engagementId, record),
      "SECURITY_DECRYPT_FAILED",
    );
    const { root } = await created();
    expectErr(
      await openAuditSigningKey(root, EngagementId.generate(), record),
      "SECURITY_DECRYPT_FAILED",
    );
  });

  test("refuses a changed sealed seed", async () => {
    const { root, engagementId, record } = await created();
    const sealed = flipBit(Uint8Array.fromBase64(record.sealed), 200).toBase64();
    expectErr(
      await openAuditSigningKey(root, engagementId, { ...record, sealed }),
      "SECURITY_DECRYPT_FAILED",
    );
  });

  test("refuses a record whose public key is not its seed's", async () => {
    const { root, engagementId, record } = await created();
    const other = unwrap(await generateSigningKeyPair()).publicKey.toBase64();
    expectErr(
      await openAuditSigningKey(root, engagementId, { ...record, publicKey: other }),
      "SECURITY_TAMPER_DETECTED",
    );
    const smallOrder = new Uint8Array(32);
    smallOrder[0] = 1;
    expectErr(
      await openAuditSigningKey(root, engagementId, {
        ...record,
        publicKey: smallOrder.toBase64(),
      }),
      "SECURITY_TAMPER_DETECTED",
    );
  });

  test("refuses a malformed record", async () => {
    const { root, engagementId, record } = await created();
    const bad: unknown[] = [
      { ...record, formatVersion: 2 },
      { ...record, publicKey: "AAAA" },
      { ...record, extra: 1 },
      {},
    ];
    for (const malformed of bad) {
      expectErr(
        await openAuditSigningKey(root, engagementId, malformed as AuditSigningKeyRecord),
        "SECURITY_REFUSED",
      );
    }
  });

  test("is a new key for every engagement", async () => {
    const root = await randomRoot();
    const a = unwrap(await createAuditSigningKey(root, EngagementId.generate()));
    const b = unwrap(await createAuditSigningKey(root, EngagementId.generate()));
    expect(a.record.publicKey).not.toBe(b.record.publicKey);
  });
});
