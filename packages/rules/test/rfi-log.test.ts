import { describe, expect, test } from "bun:test";
import { Rfi, RfiId } from "@aa/core";
import { unwrap } from "@aa/store/testing";
import fc from "fast-check";
import { rfiLog } from "#src/rules/rfi-log.ts";
import { inputOf } from "./support.ts";

/** Synthetic requests only (guardrail 6). */

const AS_OF = "2026-11-30";

const rfi = (fields: Partial<Rfi> & Pick<Rfi, "raisedAt">): Rfi => ({
  id: RfiId.generate(),
  ismIds: ["ISM-0043"],
  question: "Please supply the incident response plan (IRP-001).",
  status: "open",
  ...fields,
});

const run = async (rfis: readonly Rfi[], asOf = AS_OF) =>
  unwrap(await rfiLog.run({ ...inputOf(), rfiLog: { rfis: [...rfis], asOf } }));

describe("FR-45 RFI log", () => {
  test("numbers requests in the order they were raised, whatever order they come in", async () => {
    const first = rfi({ raisedAt: "2026-11-02", ismIds: ["ISM-1175", "ISM-0252", "ISM-0252"] });
    const second = rfi({ raisedAt: "2026-11-09", status: "answered", answer: "Attached." });
    const third = rfi({ raisedAt: "2026-11-20", status: "closed", closedAt: "2026-11-25" });
    const output = await run([third, first, second]);
    expect(output.rows).toEqual([
      {
        number: "RFI-001",
        status: "open",
        question: first.question,
        ismIds: ["ISM-0252", "ISM-1175"],
        raisedAt: "2026-11-02",
        daysOpen: 28,
      },
      {
        number: "RFI-002",
        status: "answered",
        question: second.question,
        ismIds: ["ISM-0043"],
        raisedAt: "2026-11-09",
        daysOpen: 21,
        answer: "Attached.",
      },
      {
        number: "RFI-003",
        status: "closed",
        question: third.question,
        ismIds: ["ISM-0043"],
        raisedAt: "2026-11-20",
        closedAt: "2026-11-25",
        daysOpen: 5,
      },
    ]);
  });

  test("requests raised on the same day keep the order of their time-ordered ids", async () => {
    const [a, b] = [RfiId.generate(), RfiId.generate()].sort();
    const output = await run([
      rfi({ id: b as RfiId, raisedAt: "2026-11-02", question: "Second." }),
      rfi({ id: a as RfiId, raisedAt: "2026-11-02", question: "First." }),
    ]);
    expect(output.rows.map((row) => [row.number, row.question])).toEqual([
      ["RFI-001", "First."],
      ["RFI-002", "Second."],
    ]);
  });

  test("the chase list holds the open requests, overdue first, then the longest open", async () => {
    const output = await run([
      rfi({ raisedAt: "2026-11-01", due: "2026-12-10" }),
      rfi({ raisedAt: "2026-11-20", due: "2026-11-27", ismIds: [] }),
      rfi({ raisedAt: "2026-11-10" }),
      rfi({ raisedAt: "2026-10-01", status: "answered" }),
      rfi({ raisedAt: "2026-10-02", status: "closed", closedAt: "2026-10-09" }),
    ]);
    expect(output.findings).toEqual([
      {
        ruleId: "FR-45",
        kind: "overdue-rfi",
        subject: "RFI-005",
        paths: [],
        quotes: [],
        detail: "Open for 10 days on 2026-11-30, due 2026-11-27; no control linked.",
      },
      {
        ruleId: "FR-45",
        kind: "open-rfi",
        subject: "RFI-003",
        paths: [],
        quotes: [],
        detail: "Open for 29 days on 2026-11-30, due 2026-12-10; would resolve ISM-0043.",
      },
      {
        ruleId: "FR-45",
        kind: "open-rfi",
        subject: "RFI-004",
        paths: [],
        quotes: [],
        detail: "Open for 20 days on 2026-11-30; would resolve ISM-0043.",
      },
    ]);
  });

  test("a request raised after the log's date counts as open for no days", async () => {
    const output = await run([rfi({ raisedAt: "2026-12-05" })]);
    expect(output.rows[0]?.daysOpen).toBe(0);
  });

  test("with no log given the rule is skipped; an empty log has no rows and no chase list", async () => {
    const skipped = unwrap(await rfiLog.run(inputOf()));
    expect(skipped).toMatchObject({ skippedFor: "rfiLog", rows: [], findings: [] });
    const output = await run([]);
    expect(output.skippedFor).toBeUndefined();
    expect(output.rows).toEqual([]);
    expect(output.findings).toEqual([]);
    expect(output.table.headers[0]).toBe("RFI");
  });

  test("a closed request needs its closing date, and only a closed one has one", () => {
    const base = { id: RfiId.generate(), ismIds: [], question: "Q?", raisedAt: AS_OF };
    expect(Rfi.safeParse({ ...base, status: "closed" }).success).toBe(false);
    expect(Rfi.safeParse({ ...base, status: "open", closedAt: AS_OF }).success).toBe(false);
    expect(Rfi.safeParse({ ...base, status: "closed", closedAt: AS_OF }).success).toBe(true);
  });

  test("numbers are RFI-001 onwards, one each, whatever the input order", async () => {
    const dates = fc
      .integer({ min: 0, max: 60 })
      .map((days) => Temporal.PlainDate.from("2026-10-01").add({ days }).toString());
    await fc.assert(
      fc.asyncProperty(fc.array(dates, { minLength: 1, maxLength: 20 }), async (raised) => {
        const rfis = raised.map((raisedAt) => rfi({ raisedAt }));
        const forward = await run(rfis);
        const backward = await run([...rfis].reverse());
        expect(forward.rows.map((row) => row.number)).toEqual(
          rfis.map((_, index) => `RFI-${String(index + 1).padStart(3, "0")}`),
        );
        expect(backward.rows).toEqual(forward.rows);
        expect(forward.findings).toHaveLength(rfis.length);
      }),
      { numRuns: 50 },
    );
  });

  test("its output records that the rules engine produced it (FR-50)", async () => {
    expect((await run([])).engine).toEqual({ kind: "rules", ruleId: "FR-45", version: 1 });
  });
});
