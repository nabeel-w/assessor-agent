import { describe, expect, test } from "bun:test";
import { AssessmentMethod, ControlDetails, ControlDetailsId, Responsibility } from "@aa/core";
import { aeadKeyLabel, deriveAeadKey, importRootKey, KEY_BYTES, randomBytes } from "@aa/crypto";
import fc from "fast-check";
import { decodeRow, encodeRow } from "#src/codec.ts";
import { CONTROL_DETAILS_TABLE } from "#src/index.ts";
import { errorCode, newStore, unwrap } from "./support/session.ts";

const text = fc.option(fc.string({ minLength: 1, maxLength: 300 }), { nil: undefined });

/** Synthetic details only (guardrail 6): any fields set or left out. */
const details = fc
  .record({
    ismId: fc.integer({ min: 0, max: 9999 }).map((n) => `ISM-${String(n).padStart(4, "0")}`),
    implementation: text,
    responsibility: fc.option(fc.constantFrom(...Responsibility.options), { nil: undefined }),
    provider: text,
    methods: fc.subarray([...AssessmentMethod.options]),
    businessDecision: text,
    remediation: text,
    remediationDue: fc.option(fc.constantFrom("2027-01-31", "2030-06-30"), { nil: undefined }),
    assessor: fc.string({ minLength: 1, maxLength: 60 }),
  })
  .map((d) => ({ ...d, id: ControlDetailsId.generate(), at: "2026-12-19T10:00:00Z" }))
  .map((d) => ControlDetails.safeParse(d))
  .filter((parsed) => parsed.success)
  .map((parsed) => parsed.data as ControlDetails);

describe("the control details table (#172, #173)", () => {
  test("keeps only the id in clear", () => {
    const clear = CONTROL_DETAILS_TABLE.columns.filter((column) => !column.encrypted);
    expect(clear.map((column) => column.name)).toEqual(["id"]);
  });

  test("round-trips any valid record through its sealed row", async () => {
    const root = unwrap(await importRootKey(randomBytes(KEY_BYTES)));
    const key = unwrap(await deriveAeadKey(root, aeadKeyLabel.row(CONTROL_DETAILS_TABLE.table)));
    await fc.assert(
      fc.asyncProperty(details, async (record) => {
        const row = unwrap(await encodeRow(CONTROL_DETAILS_TABLE, key, record));
        const clear = Object.entries(row).filter(([, value]) => !(value instanceof Uint8Array));
        expect(clear).toEqual([["id", record.id]]);
        expect(unwrap(await decodeRow(CONTROL_DETAILS_TABLE, key, row))).toEqual(record);
      }),
      { numRuns: 60 },
    );
  });

  test("refuses a provider named for the organisation's own control", async () => {
    const { store } = await newStore();
    const base = {
      id: ControlDetailsId.generate(),
      ismId: "ISM-1234",
      methods: ["Examine" as const],
      assessor: "Synthetic Assessor",
      at: "2026-12-19T10:00:00Z",
    };
    const own = { ...base, responsibility: "Organisation" as const, provider: "Synthetic Cloud" };
    expect(errorCode(await store.insert(CONTROL_DETAILS_TABLE, own))).toBe("USER_INVALID_ARGUMENT");
    const shared = { ...own, responsibility: "Shared" as const };
    unwrap(await store.insert(CONTROL_DETAILS_TABLE, shared));
    expect(unwrap(await store.list(CONTROL_DETAILS_TABLE))).toEqual([shared]);
    unwrap(await store.close());
  });
});
