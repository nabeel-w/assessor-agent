import { describe, expect, test } from "bun:test";
import { EvidenceFileId, type SealManifest } from "@aa/core";
import { createAuditSigningKey } from "@aa/crypto";
import { newSession } from "@aa/store/testing";
import fc from "fast-check";
import {
  checkSealManifest,
  type ManifestFacts,
  sealManifestText,
  signDestructionRecord,
  signSealManifest,
} from "#src/index.ts";
import { signSeal } from "#src/seal.ts";
import { unwrap } from "./support.ts";

const session = await newSession();
const signerOf = async () => {
  const root = unwrap(session.rootKey());
  return unwrap(await createAuditSigningKey(root, session.engagementId)).signer;
};
const signer = await signerOf();
const other = await signerOf();

const FACTS: ManifestFacts = {
  engagementId: session.engagementId,
  sealedAt: "2026-12-17T01:02:03Z",
  audit: { entries: 5, head: "a".repeat(64) },
  evidence: [{ fileId: EvidenceFileId.generate(), sha256: "b".repeat(64), sizeBytes: 10 }],
  files: [
    { path: "audit/entries.jsonl", sha256: "c".repeat(64), sizeBytes: 20 },
    { path: "exports/matrix.xlsx", sha256: "d".repeat(64), sizeBytes: 30 },
  ],
};

const text = sealManifestText(unwrap(await signSealManifest(signer, FACTS)));
const kindOf = async (manifest: string, pinned?: Uint8Array) => {
  const checked = await checkSealManifest(manifest, pinned);
  return checked.ok ? "ok" : checked.kind;
};

describe("the seal manifest", () => {
  test("verifies with its own key, and with that key pinned", async () => {
    expect(await kindOf(text)).toBe("ok");
    expect(await kindOf(text, signer.publicKey)).toBe("ok");
  });

  test("another key pinned is a mismatch", async () => {
    expect(await kindOf(text, other.publicKey)).toBe("public_key_mismatch");
  });

  test("text that is not a manifest is malformed", async () => {
    for (const bad of ["", "{}", "[]", text.replace('"formatVersion": 1', '"formatVersion": 2')]) {
      expect(await kindOf(bad)).toBe("manifest_malformed");
    }
  });

  test("a change the JSON parser ignores is still caught: the text must be as written", async () => {
    const reformatted = [
      text.replace("\n", "\t"),
      text.replace("{\n", "{\r\n"),
      `${text} `,
      text.trimEnd(),
      `${JSON.stringify(JSON.parse(text))}\n`,
    ];
    for (const changed of reformatted) {
      expect(changed).not.toBe(text);
      expect(await kindOf(changed)).toBe("manifest_malformed");
      expect(await kindOf(changed, signer.publicKey)).toBe("manifest_malformed");
    }
  });

  test("a manifest listing one path twice is malformed", async () => {
    const twice = { ...FACTS, files: [FACTS.files[0], FACTS.files[0]] } as ManifestFacts;
    const signed = sealManifestText(unwrap(await signSealManifest(signer, twice)));
    expect(await kindOf(signed)).toBe("manifest_malformed");
  });

  test("changing any signed value, or moving an entry between lists, breaks the signature", async () => {
    const edits: ((manifest: SealManifest) => void)[] = [
      (m) => {
        m.sealedAt = "2026-12-18T01:02:03Z";
      },
      (m) => {
        m.audit.entries = 4;
      },
      (m) => {
        m.files = m.files.map((file) => ({ ...file, sizeBytes: file.sizeBytes + 1 }));
      },
      (m) => {
        m.files = m.files.map((file) => ({ ...file, path: `${file.path}.old` }));
      },
      (m) => {
        m.files.pop();
      },
      (m) => {
        m.evidence.pop();
      },
    ];
    for (const edit of edits) {
      const parsed = JSON.parse(text);
      edit(parsed);
      expect(await kindOf(JSON.stringify(parsed))).toBe("signature_invalid");
    }
  });

  test("a key swapped in with its own valid signature still fails the pin", async () => {
    const forged = sealManifestText(unwrap(await signSealManifest(other, FACTS)));
    expect(await kindOf(forged)).toBe("ok");
    expect(await kindOf(forged, signer.publicKey)).toBe("public_key_mismatch");
  });

  test("any flipped digest character is caught", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 63 }), async (at) => {
        const parsed = JSON.parse(text);
        const digest: string = parsed.files[0].sha256;
        parsed.files[0].sha256 = `${digest.slice(0, at)}e${digest.slice(at + 1)}`;
        expect(await kindOf(JSON.stringify(parsed))).toBe("signature_invalid");
      }),
      { numRuns: 30 },
    );
  });

  test("a chain seal's or a destruction record's signature never passes as a manifest's", async () => {
    const seal = unwrap(
      await signSeal(signer, {
        engagementId: session.engagementId,
        entries: 5,
        head: "a".repeat(64),
        at: FACTS.sealedAt,
      }),
    );
    const record = unwrap(
      await signDestructionRecord(signer, {
        engagementId: session.engagementId,
        destroyedAt: FACTS.sealedAt,
        auditStatus: "intact",
        auditEntries: 5,
        auditHead: "a".repeat(64),
      }),
    );
    for (const signature of [seal.signature, record.signature]) {
      const parsed = { ...JSON.parse(text), signature };
      expect(await kindOf(JSON.stringify(parsed))).toBe("signature_invalid");
    }
  });
});
