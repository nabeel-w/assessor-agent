import { describe, expect, test } from "bun:test";
import { aaError, EngagementId, err, IngestReport, ok } from "@aa/core";
import { afterIndexing } from "#src/commands/ingest.ts";
import { renderIngestText } from "#src/ingest/render.ts";

/** Synthetic report only (guardrail 6). */
const REPORT: IngestReport = {
  engagementId: EngagementId.generate(),
  label: "OS",
  complete: true,
  found: 2,
  stored: 2,
  unchanged: 0,
  skipped: { hidden: 0, symlink: 0, special: 0 },
  chunks: 5,
  bytes: 2048,
  discarded: 0,
  problems: [],
};

describe("an index step that fails after a good ingest (#127)", () => {
  test("is a warning on the report, not a failed run", () => {
    const failed = err(aaError("INTERNAL_UNEXPECTED", "synthetic index failure"));
    const report = afterIndexing(REPORT, failed);
    expect(report).toEqual({ ...REPORT, notIndexed: "INTERNAL_UNEXPECTED" });
    expect(IngestReport.safeParse(report).success).toBe(true);
    expect(renderIngestText(report)).toContain(
      "The evidence is stored, but the keyword index was not updated (INTERNAL_UNEXPECTED).",
    );
  });

  test("a good index step leaves the report as it was", () => {
    expect(afterIndexing(REPORT, ok(undefined))).toEqual(REPORT);
    expect(renderIngestText(REPORT)).not.toContain("keyword index");
  });
});
