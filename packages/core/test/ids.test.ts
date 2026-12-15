import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { z } from "zod";
import {
  AuditEntryId,
  BlobId,
  ChunkId,
  DecisionId,
  defineId,
  EngagementId,
  EvidenceFileId,
  MemoryItemId,
  ProposalId,
  RfiId,
  RuleResultId,
} from "#src/ids.ts";

const ID_SCHEMAS = {
  AuditEntryId,
  BlobId,
  ChunkId,
  DecisionId,
  EngagementId,
  EvidenceFileId,
  MemoryItemId,
  ProposalId,
  RfiId,
  RuleResultId,
};

describe.each(Object.entries(ID_SCHEMAS))("%s", (_name, Id) => {
  test("generated ids parse", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 50 }), (n) => {
        for (let i = 0; i < n; i += 1) expect(Id.safeParse(Id.generate()).success).toBe(true);
      }),
    );
  });

  test("other UUID versions are rejected", () => {
    fc.assert(
      fc.property(fc.uuid({ version: [1, 2, 3, 4, 5, 6, 8] }), (uuid) => {
        expect(Id.safeParse(uuid.toLowerCase()).success).toBe(false);
      }),
    );
  });

  test("uppercase and malformed UUIDv7 strings are rejected", () => {
    fc.assert(
      fc.property(fc.uuid({ version: 7 }), (uuid) => {
        expect(Id.safeParse(uuid.toLowerCase()).success).toBe(true);
        fc.pre(/[a-f]/.test(uuid.toLowerCase()));
        expect(Id.safeParse(uuid.toUpperCase()).success).toBe(false);
        expect(Id.safeParse(` ${uuid.toLowerCase()}`).success).toBe(false);
      }),
    );
  });

  test("ids generated in sequence sort in creation order", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 500 }), (n) => {
        const ids = Array.from({ length: n }, () => Id.generate());
        expect(ids.toSorted()).toEqual(ids);
        expect(new Set(ids).size).toBe(n);
      }),
    );
  });
});

describe("defineId", () => {
  test("error messages name the id type", () => {
    const WidgetId = defineId("WidgetId");
    const result = WidgetId.safeParse("not-a-uuid");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("WidgetId must be a lowercase UUIDv7");
  });

  test("ids compose into object schemas and JSON Schema", () => {
    const Row = z.object({ id: ChunkId, engagementId: EngagementId });
    const row = { id: ChunkId.generate(), engagementId: EngagementId.generate() };
    expect(Row.parse(row)).toEqual(row);
    expect(JSON.stringify(z.toJSONSchema(ChunkId))).toContain('"pattern"');
  });
});
