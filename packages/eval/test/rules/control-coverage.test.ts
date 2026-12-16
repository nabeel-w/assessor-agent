import { beforeAll, describe, expect, test } from "bun:test";
import { unwrap } from "@aa/audit/testing";
import type { ControlCoverageRow } from "@aa/core";
import { controlCoverage, type RuleOutput } from "@aa/rules";
import {
  comparable,
  ingestPack,
  labelledFindings,
  type PackRun,
  sortedJson,
} from "./pack-engagement.ts";

/**
 * FR-43 golden test: the coverage check of the ingested synthetic pack's annex against the pack's
 * scope makes exactly the labelled findings. No ISM release is bundled yet (#21), so the pinned
 * release is synthetic (see `ingestPack`); rescinded controls and revisions, which the pack does
 * not label, are covered by the unit tests in `@aa/rules`.
 */

let pack: PackRun;
let output: RuleOutput<ControlCoverageRow>;

beforeAll(async () => {
  pack = await ingestPack();
  output = unwrap(await controlCoverage.run(pack.input));
}, 60_000);

describe("FR-43 control coverage on the synthetic pack", () => {
  test("its findings are the labelled FR-43 findings", () => {
    const expected = labelledFindings(pack.labels, "FR-43");
    expect(expected.length).toBeGreaterThan(0);
    expect(sortedJson(output.findings.map(comparable))).toEqual(
      sortedJson(expected.map(comparable)),
    );
  });

  test("every control in scope is listed or flagged, once, with the ids normalised", () => {
    const scope = pack.labels.pack.scope;
    const inScope = output.rows.filter((row) => row.inScope);
    expect(inScope.map((row) => row.ismId)).toEqual([...scope].sort());
    const listedAs = new Map(output.rows.map((row) => [row.ismId, row.listedAs]));
    expect(listedAs.get("ISM-0974")).toBe("ism-0974");
    expect(listedAs.get("ISM-1173")).toBe("ISM 1173");
    expect(listedAs.get("ISM-1546")).toBe("1546");
  });

  test("its output records that the rules engine produced it (FR-50)", () => {
    expect(output.engine).toEqual({ kind: "rules", ruleId: "FR-43", version: 1 });
  });
});
