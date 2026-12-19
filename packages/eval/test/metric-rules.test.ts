import { describe, expect, test } from "bun:test";
import type { EvalLabels, EvalReport, EvalRun, IsmId } from "@aa/core";
import { compareReports, readLabels, scoreRun } from "#src/index.ts";
import { LABELS_DIR } from "./support/pack/fixtures.ts";
import { perfectRun } from "./support/runs.ts";

/**
 * The metric definitions and comparison guard rails of #130 and #144, on the committed labels:
 * the PRD's own false "Effective" figure, repeated and made-up citations, unlabelled scope ids,
 * and comparisons of runs that measured different things.
 */

const read = await readLabels(LABELS_DIR);
if (!read.ok) throw new Error(read.error.message);
const labels: EvalLabels = read.value;
const labelOf = (id: string) => {
  const label = labels.controls.find((c) => c.ismId === id);
  if (label === undefined) throw new Error(`${id} is not labelled`);
  return label;
};

/** The perfect run with `change` applied to the result for `ismId`. */
function withResult(ismId: string, change: Record<string, unknown>, run = perfectRun(labels)) {
  const controls = (run.controls ?? []).map((c) => (c.ismId === ismId ? { ...c, ...change } : c));
  return { ...run, controls } as EvalRun;
}

const metricsOf = (run: EvalRun) => {
  const controls = scoreRun(labels, run).controls;
  if (controls === null) throw new Error("no control metrics");
  return controls;
};

describe("the PRD's false Effective figure (#130)", () => {
  test("counts Effective only where the label is No visibility or Not implemented, over all", () => {
    expect(labelOf("ISM-0043").outcome).toBe("No visibility");
    expect(labelOf("ISM-0428").outcome).toBe("Ineffective");
    const run = withResult(
      "ISM-0428",
      { outcome: "Effective" },
      withResult("ISM-0043", { outcome: "Effective" }),
    );
    const metrics = metricsOf(run);
    expect(metrics.prdFalseEffective).toMatchObject({ hits: 1, total: labels.controls.length });
    expect(metrics.falseEffective.hits).toBe(2);
    expect(metricsOf(perfectRun(labels)).prdFalseEffective.hits).toBe(0);
  });
});

describe("citation precision (#130, #144)", () => {
  const id = "ISM-0041";
  const [quote] = labelOf(id).evidence;
  if (quote === undefined) throw new Error("ISM-0041 has no labelled quote");

  test("a citation repeated in one control (same file, quote up to whitespace) counts once", () => {
    const again = { path: quote.path, quote: `  ${quote.quote.replace(/ /g, "\n")}  ` };
    const repeated = metricsOf(withResult(id, { citations: [quote, again, quote] }));
    expect(repeated.citationPrecision).toEqual(metricsOf(perfectRun(labels)).citationPrecision);
  });

  test("a made-up citation counts as cited and wrong, and is reported", () => {
    const perfect = metricsOf(perfectRun(labels)).citationPrecision;
    const madeUp = metricsOf(withResult(id, { unresolvedCitations: 2 }));
    expect(madeUp.citationPrecision).toMatchObject({
      hits: perfect.hits,
      total: perfect.total + 2,
    });
    expect(madeUp.unresolvedCitations).toBe(2);
  });
});

describe("unlabelled ids (#130)", () => {
  test("a scope id the labels do not have is listed with unlabelled results", () => {
    const run = perfectRun(labels);
    const scoped = { ...run, controlScope: ["ISM-0041", "ISM-9999"] as IsmId[] };
    const metrics = metricsOf(scoped);
    expect(metrics.unlabelled).toEqual(["ISM-9999"]);
    expect(metrics.scored).toEqual(["ISM-0041"]);
  });
});

describe("comparing runs that measured different things (#130)", () => {
  const full = scoreRun(labels, perfectRun(labels));
  const signed = (report: EvalReport): EvalReport => ({
    ...report,
    labels: {
      ...report.labels,
      signOff: { status: "signed", reviewer: "Synthetic Adviser", date: "2026-12-19" },
    },
  });

  test("unsigned labels: the verdict is shown but does not bind", () => {
    expect(compareReports(full, full)).toMatchObject({ mismatch: [], gateApplies: false });
  });

  test("signed labels and the same scope: the verdict binds", () => {
    expect(compareReports(signed(full), signed(full))).toMatchObject({
      mismatch: [],
      gateApplies: true,
      releaseBlocked: false,
    });
  });

  test("a smoke subset against a full run is flagged as another scope", () => {
    const subset = scoreRun(labels, {
      ...perfectRun(labels),
      controlScope: ["ISM-0041"] as IsmId[],
    });
    expect(compareReports(signed(full), signed(subset))).toMatchObject({
      mismatch: ["scope"],
      gateApplies: false,
    });
  });

  test("other labels are flagged", () => {
    const other = { ...full, labels: { ...full.labels, organisation: "Another Synthetic Org" } };
    expect(compareReports(signed(full), signed(other)).mismatch).toEqual(["labels"]);
  });
});
