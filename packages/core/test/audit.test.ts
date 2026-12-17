import { describe, expect, test } from "bun:test";
import {
  AuditAction,
  AuditEntry,
  AuditEvent,
  AuditSeal,
  AuditSigningKeyRecord,
  AuditVerifyReport,
  ChunkId,
  checkAuditEvent,
  EngagementId,
  GENESIS_AUDIT_ACTION,
  LlmCallContextSnapshot,
  PromptVersion,
} from "#src/index.ts";

const header = {
  id: Bun.randomUUIDv7(),
  seq: 0,
  prevHash: "0".repeat(64),
  at: "2026-12-15T01:02:03.456Z",
  actor: "assessor",
} as const;

const created = {
  action: "engagement.created",
  payload: {
    name: "Synthetic Pty Ltd",
    classification: "P",
    ismVersion: "2026.12",
    endpoint: "http://127.0.0.1:8080/v1",
    insecureLan: false,
  },
} as const;

describe("audit events", () => {
  test("action names come from the events, and the log starts with the engagement's creation", () => {
    expect(AuditAction.options).toEqual(
      AuditEvent.options.map((option) => option.shape.action.value),
    );
    expect(AuditAction.options).toContain(GENESIS_AUDIT_ACTION);
  });

  test("each payload is a closed schema of its own action", () => {
    expect(AuditEvent.safeParse(created).success).toBe(true);
    const extra = { ...created, payload: { ...created.payload, apiKey: "x" } };
    expect(AuditEvent.safeParse(extra).success).toBe(false);
    const swapped = { action: "engagement.locked", payload: created.payload };
    expect(AuditEvent.safeParse(swapped).success).toBe(false);
    expect(AuditEvent.safeParse({ action: "made.up", payload: {} }).success).toBe(false);
  });

  test("a recovery records the head that was signed before it", () => {
    const signedBefore = { signedEntries: 3, signedHead: "a".repeat(64) };
    const resealed = { action: "audit.resealed", payload: { entries: 1, ...signedBefore } };
    expect(AuditEvent.safeParse(resealed).success).toBe(true);
    for (const payload of [{ entries: 1 }, { entries: 1, signedEntries: 3 }]) {
      expect(AuditEvent.safeParse({ action: "audit.resealed", payload }).success).toBe(false);
    }
  });
});

describe("a model call (P5-T1)", () => {
  const called = {
    action: "model.called",
    payload: {
      role: "chat",
      operation: "stream",
      provider: "llama-cpp",
      host: "127.0.0.1:8080",
      model: "synthetic-model",
      serverModel: "synthetic-model-q4",
      serverVersion: "b4242-synthetic",
      promptVersion: "propose@3",
      chunkIds: [ChunkId.generate()],
      repair: false,
      attempts: 1,
      requestBytes: 120,
      responseBytes: 300,
      promptTokens: 12,
      completionTokens: 5,
      durationMs: 40,
      outcome: "ok",
    },
  } as const;

  test("records sizes, ids and counts, and has no field for content", () => {
    expect(AuditEvent.safeParse(called).success).toBe(true);
    for (const extra of [{ prompt: "x" }, { reply: "x" }, { apiKey: "x" }]) {
      const payload = { ...called.payload, ...extra };
      expect(AuditEvent.safeParse({ ...called, payload }).success).toBe(false);
    }
  });

  test("refuses server text that is not printable ASCII, and an unknown outcome", () => {
    for (const bad of [
      { serverModel: "a\nb" },
      { serverVersion: "x".repeat(129) },
      { outcome: "maybe" },
      { chunkIds: ["not-an-id"] },
    ]) {
      const payload = { ...called.payload, ...bad };
      expect(AuditEvent.safeParse({ ...called, payload }).success).toBe(false);
    }
  });

  test("a prompt version is <name>@<number>", () => {
    for (const good of ["propose@3", "ask.v2@10"])
      expect(PromptVersion.safeParse(good).success).toBe(true);
    for (const bad of ["propose", "Propose@3", "@3", "propose@x"]) {
      expect(PromptVersion.safeParse(bad).success).toBe(false);
    }
  });

  test("checkAuditEvent redacts secret-shaped text before the schema sees it", () => {
    const secret = "sk-abcdefghijklmnopqrstuvwx";
    const host = { ...called.payload, host: `${secret}.example:443` };
    expect(checkAuditEvent({ ...called, payload: host })).toMatchObject({
      ok: true,
      value: { payload: { host: "[redacted].example:443" } },
    });
    for (const bad of [{ model: secret }, { promptVersion: "sk-abcdefghijklmnopqrst@1" }]) {
      const payload = { ...called.payload, ...bad };
      expect(AuditEvent.safeParse({ ...called, payload }).success).toBe(true);
      expect(checkAuditEvent({ ...called, payload })).toMatchObject({
        ok: false,
        error: { code: "USER_INVALID_ARGUMENT" },
      });
    }
  });

  test("a call's context is parsed into a frozen copy", () => {
    const chunkIds = [ChunkId.generate()];
    const parsed = LlmCallContextSnapshot.parse({ promptVersion: "propose@3", chunkIds });
    chunkIds.push(ChunkId.generate());
    expect(parsed.chunkIds).toHaveLength(1);
    expect(Object.isFrozen(parsed) && Object.isFrozen(parsed.chunkIds)).toBe(true);
    expect(LlmCallContextSnapshot.safeParse({ chunkIds: 5 }).success).toBe(false);
  });
});

describe("a stored audit entry", () => {
  test("takes a payload that matches its action", () => {
    expect(AuditEntry.safeParse({ ...header, ...created }).success).toBe(true);
  });

  test("refuses a payload of another action, a missing payload and a bad header", () => {
    const locked = { action: "engagement.locked", payload: created.payload };
    expect(AuditEntry.safeParse({ ...header, ...locked }).success).toBe(false);
    expect(AuditEntry.safeParse({ ...header, action: created.action }).success).toBe(false);
    for (const bad of [{ seq: -1 }, { prevHash: "A".repeat(64) }, { actor: "model" }]) {
      expect(AuditEntry.safeParse({ ...header, ...created, ...bad }).success).toBe(false);
    }
  });
});

describe("the seal, the signing key record and the verify report", () => {
  const key = new Uint8Array(32).toBase64();
  const seal = {
    formatVersion: 1,
    engagementId: EngagementId.generate(),
    entries: 3,
    head: "a".repeat(64),
    at: header.at,
    publicKey: key,
    signature: new Uint8Array(64).toBase64(),
  };

  test("a seal needs every field, at its exact length", () => {
    expect(AuditSeal.safeParse(seal).success).toBe(true);
    for (const bad of [{ entries: 0 }, { publicKey: "AAAA" }, { signature: key }, { more: 1 }]) {
      expect(AuditSeal.safeParse({ ...seal, ...bad }).success).toBe(false);
    }
  });

  test("a signing key record holds a public key and one wrapped key", () => {
    const sealed = new Uint8Array(61).toBase64();
    expect(
      AuditSigningKeyRecord.safeParse({ formatVersion: 1, publicKey: key, sealed }).success,
    ).toBe(true);
    expect(
      AuditSigningKeyRecord.safeParse({ formatVersion: 1, publicKey: key, sealed: key }).success,
    ).toBe(false);
  });

  test("a report names one problem or none", () => {
    const report = {
      engagementId: seal.engagementId,
      status: "tampered",
      entries: 2,
      signedEntries: 3,
      head: seal.head,
      signedAt: seal.at,
      publicKeyFingerprint: "b".repeat(64),
      pinned: false,
      problem: { kind: "truncated", seq: 2 },
    };
    expect(AuditVerifyReport.safeParse(report).success).toBe(true);
    const unknown = { ...report, problem: { kind: "other", seq: null } };
    expect(AuditVerifyReport.safeParse(unknown).success).toBe(false);
  });
});
