import { expect, test } from "bun:test";
import { EngagementId } from "@aa/core";
import type { SealedRow } from "@aa/store";
import { AUDIT_TABLE } from "@aa/store/audit";
import fc from "fast-check";
import { checkChain, genesisHash } from "#src/chain.ts";
import { inspect } from "#src/inspect.ts";
import { auditedEngagement, unwrap } from "./support.ts";

/**
 * Property: every change to a stored chain that is not a no-op (an entry dropped, moved,
 * repeated, or any column of it changed) is reported as tampered, by the keyless check with the
 * public key pinned and without it.
 */
const ENTRIES = 6;
const audited = await auditedEngagement(ENTRIES);
const rows = unwrap(audited.store.sealedRows(AUDIT_TABLE, "seq"));
const seal = unwrap(await audited.store.readSeal());
unwrap(await audited.store.close());

type Mutation = (rows: SealedRow[]) => SealedRow[];

const index = fc.nat({ max: ENTRIES - 1 });
const COLUMNS = AUDIT_TABLE.columns.map((column) => column.name);

/** A different value of the same kind: one bit of a blob, one character of text, a number + 1. */
function changed(value: SealedRow[string], at: number): SealedRow[string] {
  if (value instanceof Uint8Array) {
    const copy = value.slice();
    copy[at % copy.length] = (copy[at % copy.length] ?? 0) ^ (1 << (at % 8));
    return copy;
  }
  if (typeof value === "number") return value + 1 + (at % 3);
  const text = String(value);
  const i = at % text.length;
  return `${text.slice(0, i)}${text[i] === "0" ? "1" : "0"}${text.slice(i + 1)}`;
}

const mutation: fc.Arbitrary<Mutation> = fc.oneof(
  index.map((i) => (all: SealedRow[]) => all.filter((_, j) => j !== i)),
  fc
    .tuple(index, index)
    .filter(([i, j]) => i !== j)
    .map(([i, j]) => (all: SealedRow[]) => {
      const copy = [...all];
      [copy[i], copy[j]] = [copy[j] as SealedRow, copy[i] as SealedRow];
      return copy;
    }),
  fc.tuple(index, fc.nat({ max: ENTRIES })).map(([i, at]) => (all: SealedRow[]) => {
    const copy = [...all];
    copy.splice(at, 0, all[i] as SealedRow);
    return copy;
  }),
  fc.tuple(index, fc.constantFrom(...COLUMNS), fc.nat()).map(
    ([i, column, at]) =>
      (all: SealedRow[]) =>
        all.map((row, j) =>
          j === i ? { ...row, [column]: changed(row[column] ?? null, at) } : row,
        ),
  ),
);

test("the stored chain is intact before any change", async () => {
  const { report } = await inspect(audited.engagementId, rows, seal, audited.publicKey);
  expect(report.status).toBe("intact");
  expect(checkChain(audited.engagementId, rows).ok).toBe(true);
});

test("every change to the entries is detected, pinned or not", async () => {
  await fc.assert(
    fc.asyncProperty(mutation, fc.boolean(), async (mutate, pinned) => {
      const pin = pinned ? audited.publicKey : undefined;
      const { report } = await inspect(audited.engagementId, mutate(rows), seal, pin);
      expect(report.status).toBe("tampered");
    }),
    { numRuns: 300 },
  );
});

test("a chain does not verify under another engagement", async () => {
  const other = EngagementId.generate();
  expect(genesisHash(other)).not.toEqual(genesisHash(audited.engagementId));
  expect(checkChain(other, rows).ok).toBe(false);
});
