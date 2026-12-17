import { describe, expect, test } from "bun:test";
import { AssessmentOutcome, Decision, DecisionAction, DecisionId, ProposalId } from "@aa/core";
import { aeadKeyLabel, deriveAeadKey, importRootKey, KEY_BYTES, randomBytes } from "@aa/crypto";
import fc from "fast-check";
import { decodeRow, encodeRow } from "#src/codec.ts";
import { DECISIONS_TABLE } from "#src/index.ts";
import { errorCode, newStore, unwrap } from "./support/session.ts";

/** Synthetic decisions only (guardrail 6): any action, outcome, reason and assessor name. */
const decision = fc
  .record({
    onProposal: fc.boolean(),
    ismId: fc.integer({ min: 0, max: 9999 }).map((n) => `ISM-${String(n).padStart(4, "0")}`),
    action: fc.constantFrom(...DecisionAction.options),
    outcome: fc.constantFrom(...AssessmentOutcome.options),
    rationale: fc.option(fc.string({ minLength: 1, maxLength: 300 }), { nil: undefined }),
    assessor: fc.string({ minLength: 1, maxLength: 60 }),
    at: fc.date({ min: new Date(2026, 0, 1), max: new Date(2040, 0, 1), noInvalidDate: true }),
  })
  .map(({ onProposal, ...d }) => ({
    ...d,
    id: DecisionId.generate(),
    ...(onProposal && { proposalId: ProposalId.generate() }),
    at: d.at.toISOString(),
  }))
  .map((d) => Decision.safeParse(d))
  .filter((parsed) => parsed.success)
  .map((parsed) => parsed.data as Decision);

describe("the decisions table (P5-T5)", () => {
  test("keeps only the id in clear", () => {
    const clear = DECISIONS_TABLE.columns.filter((column) => !column.encrypted);
    expect(clear.map((column) => column.name)).toEqual(["id"]);
  });

  test("round-trips any valid decision through its sealed row", async () => {
    const root = unwrap(await importRootKey(randomBytes(KEY_BYTES)));
    const key = unwrap(await deriveAeadKey(root, aeadKeyLabel.row(DECISIONS_TABLE.table)));
    await fc.assert(
      fc.asyncProperty(decision, async (record) => {
        const row = unwrap(await encodeRow(DECISIONS_TABLE, key, record));
        const clear = Object.entries(row).filter(([, value]) => !(value instanceof Uint8Array));
        expect(clear).toEqual([["id", record.id]]);
        expect(unwrap(await decodeRow(DECISIONS_TABLE, key, row))).toEqual(record);
      }),
      { numRuns: 60 },
    );
  });

  test("refuses a reject with no reason, and stores and lists the rest", async () => {
    const { store } = await newStore();
    const base = {
      id: DecisionId.generate(),
      proposalId: ProposalId.generate(),
      ismId: "ISM-1234",
      outcome: "Not assessed" as const,
      assessor: "Synthetic Assessor",
      at: "2026-12-17T10:00:00Z",
    };
    const reject = { ...base, action: "reject" as const };
    expect(errorCode(await store.insert(DECISIONS_TABLE, reject))).toBe("USER_INVALID_ARGUMENT");
    const kept = { ...reject, rationale: "The screenshot predates the change." };
    unwrap(await store.insert(DECISIONS_TABLE, kept));
    expect(unwrap(await store.list(DECISIONS_TABLE))).toEqual([kept]);
    unwrap(await store.close());
  });
});
