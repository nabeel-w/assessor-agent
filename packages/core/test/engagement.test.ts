import { describe, expect, test } from "bun:test";
import {
  AUDIT_SIGNING_KEY_FORMAT_VERSION,
  DESTRUCTION_RECORD_FORMAT_VERSION,
  DestructionRecord,
  ENGAGEMENT_MANIFEST_FORMAT_VERSION,
  EngagementManifest,
  LockReason,
  UnlockMethod,
  UnlockReport,
} from "#src/index.ts";
import { ARGON2_SALT_BYTES, ARGON2ID_PARAMS } from "#src/kdf-params.ts";
import { KEY_WRAPS_FORMAT_VERSION, WRAPPED_KEY_BYTES } from "#src/key-wraps.ts";

const bytes = (length: number) => new Uint8Array(length).fill(7).toBase64();
const id = Bun.randomUUIDv7();

const manifest = {
  formatVersion: ENGAGEMENT_MANIFEST_FORMAT_VERSION,
  id,
  createdAt: "2000-01-02T03:04:05.000Z",
  classification: "P",
  ismVersion: "2000.06",
  endpoint: "http://127.0.0.1:8080/v1",
  keys: {
    formatVersion: KEY_WRAPS_FORMAT_VERSION,
    passphrase: {
      argon2id: { ...ARGON2ID_PARAMS },
      salt: bytes(ARGON2_SALT_BYTES),
      sealed: bytes(WRAPPED_KEY_BYTES),
    },
  },
  auditKey: {
    formatVersion: AUDIT_SIGNING_KEY_FORMAT_VERSION,
    publicKey: bytes(32),
    sealed: bytes(WRAPPED_KEY_BYTES),
  },
};

const record = {
  formatVersion: DESTRUCTION_RECORD_FORMAT_VERSION,
  engagementId: id,
  destroyedAt: "2000-01-02T03:04:05.000Z",
  auditStatus: "intact",
  auditEntries: 4,
  auditHead: "a".repeat(64),
  publicKey: bytes(32),
  signature: bytes(64),
};

describe("engagement.toml (EngagementManifest)", () => {
  test("holds only the spec's plaintext fields", () => {
    expect(EngagementManifest.safeParse(manifest).success).toBe(true);
    // The engagement's name is the client's: it is never in the plaintext manifest.
    expect(EngagementManifest.safeParse({ ...manifest, name: "Synthetic" }).success).toBe(false);
  });

  test.each([
    ["another format version", { formatVersion: 2 }],
    ["a malformed id", { id: "../x" }],
    ["an unknown classification", { classification: "TOP" }],
    ["a malformed ISM release", { ismVersion: "2000" }],
    ["an endpoint with a password", { endpoint: "http://u:p@127.0.0.1/v1" }],
    ["no audit key", { auditKey: undefined }],
  ])("refuses %s", (_, edit) => {
    expect(EngagementManifest.safeParse({ ...manifest, ...edit }).success).toBe(false);
  });
});

describe("DestructionRecord", () => {
  test("accepts a record with or without a signed head", () => {
    expect(DestructionRecord.safeParse(record).success).toBe(true);
    expect(DestructionRecord.safeParse({ ...record, auditHead: null }).success).toBe(true);
  });

  test.each([
    ["a status verify never gives", { auditStatus: "unknown" }],
    ["a negative entry count", { auditEntries: -1 }],
    ["a short signature", { signature: bytes(63) }],
    ["an unknown field", { name: "Synthetic" }],
  ])("refuses %s", (_, edit) => {
    expect(DestructionRecord.safeParse({ ...record, ...edit }).success).toBe(false);
  });
});

describe("unlock and lock", () => {
  test("an unlock is by keychain, passphrase or recovery code; a lock by hand, exit or idle", () => {
    expect(UnlockMethod.options).toEqual(["keychain", "passphrase", "recovery"]);
    expect(LockReason.options).toEqual(["manual", "exit", "idle"]);
  });

  test("an unlock report counts at least the session's own entries", () => {
    const report = { engagementId: id, via: "keychain", keychainError: null, auditEntries: 4 };
    expect(UnlockReport.safeParse(report).success).toBe(true);
    expect(UnlockReport.safeParse({ ...report, auditEntries: 0 }).success).toBe(false);
  });
});
