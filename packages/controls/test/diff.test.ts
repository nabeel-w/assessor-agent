import { describe, expect, test } from "bun:test";
import type { Control, IsmId } from "@aa/core";
import fc from "fast-check";
import { diffReleases, diffSnapshots } from "#src/index.ts";
import { fixtureSource, syntheticSnapshot } from "./support.ts";

describe("diffSnapshots between the synthetic releases (golden)", () => {
  const source = fixtureSource("2000.01", "2000.06");

  test("2000.01 to 2000.06: one control added, one revised, none removed", () => {
    expect(diffReleases(source, "2000.01", "2000.06")).toEqual({
      ok: true,
      value: {
        from: "2000.01",
        to: "2000.06",
        added: ["ISM-9009"],
        removed: [],
        revised: [{ ismId: "ISM-9002", fromRevision: 2, toRevision: 3, statementChanged: false }],
      },
    });
  });

  test("the other way round, the added control is removed and the revision goes back", () => {
    const back = diffReleases(source, "2000.06", "2000.01");
    expect(back.ok && back.value).toMatchObject({
      added: [],
      removed: ["ISM-9009"],
      revised: [{ ismId: "ISM-9002", fromRevision: 3, toRevision: 2 }],
    });
  });

  test("without --to, the newest bundled release is the other side", () => {
    const toNewest = diffReleases(source, "2000.01", undefined);
    expect(toNewest.ok && toNewest.value.to).toBe("2000.06");
  });

  test("a release this build lacks is the user's to fix, on either side", () => {
    for (const [from, to] of [
      ["2001.01", "2000.06"],
      ["2000.01", "2001.01"],
    ] as const) {
      const result = diffReleases(source, from, to);
      expect(result.ok ? "ok" : result.error.code).toBe("USER_NOT_FOUND");
    }
  });
});

/** A release of up to 12 controls drawn from 20 ids, each with a revision and one of two statements. */
const release = fc.uniqueArray(
  fc.record({
    ismId: fc.integer({ min: 9000, max: 9019 }).map((n): IsmId => `ISM-${n}`),
    revision: fc.integer({ min: 0, max: 3 }),
    statement: fc.constantFrom("Synthetic statement A.", "Synthetic statement B."),
  }),
  { selector: (control) => control.ismId, maxLength: 12 },
);

const snapshot = (version: string, controls: readonly Partial<Control>[]) =>
  syntheticSnapshot(version, controls as (Partial<Control> & { ismId: IsmId })[]);

describe("diffSnapshots (fast-check)", () => {
  test("added and removed are exactly the set differences, sorted and disjoint", () => {
    fc.assert(
      fc.property(release, release, (a, b) => {
        const diff = diffSnapshots(snapshot("2000.01", a), snapshot("2000.06", b));
        const [idsA, idsB] = [new Set(a.map((c) => c.ismId)), new Set(b.map((c) => c.ismId))];
        expect(diff.added).toEqual([...idsB].filter((id) => !idsA.has(id)).sort());
        expect(diff.removed).toEqual([...idsA].filter((id) => !idsB.has(id)).sort());
      }),
    );
  });

  test("revised lists exactly the shared controls whose revision or statement changed", () => {
    fc.assert(
      fc.property(release, release, (a, b) => {
        const diff = diffSnapshots(snapshot("2000.01", a), snapshot("2000.06", b));
        const before = new Map(a.map((c) => [c.ismId, c]));
        const expected = b
          .filter((c) => {
            const old = before.get(c.ismId);
            return (
              old !== undefined && (old.revision !== c.revision || old.statement !== c.statement)
            );
          })
          .map((c) => c.ismId)
          .sort();
        expect(diff.revised.map((r) => r.ismId)).toEqual(expected);
        for (const revised of diff.revised) {
          expect(revised.fromRevision).toBe(before.get(revised.ismId)?.revision ?? -1);
          expect(revised.statementChanged).toBe(
            before.get(revised.ismId)?.statement !==
              b.find((c) => c.ismId === revised.ismId)?.statement,
          );
        }
      }),
    );
  });

  test("a release diffed with itself changes nothing, and swapping sides swaps added and removed", () => {
    fc.assert(
      fc.property(release, release, (a, b) => {
        const [x, y] = [snapshot("2000.01", a), snapshot("2000.06", b)];
        expect(diffSnapshots(x, x)).toMatchObject({ added: [], removed: [], revised: [] });
        const [forth, back] = [diffSnapshots(x, y), diffSnapshots(y, x)];
        expect([back.added, back.removed]).toEqual([forth.removed, forth.added]);
        expect(back.revised.map((r) => r.ismId)).toEqual(forth.revised.map((r) => r.ismId));
      }),
    );
  });

  test("the diff is deterministic: the order controls are given in does not matter", () => {
    fc.assert(
      fc.property(release, release, (a, b) => {
        const forth = diffSnapshots(snapshot("2000.01", a), snapshot("2000.06", b));
        const shuffled = diffSnapshots(
          snapshot("2000.01", a.toReversed()),
          snapshot("2000.06", b.toReversed()),
        );
        expect(shuffled).toEqual(forth);
      }),
    );
  });
});
