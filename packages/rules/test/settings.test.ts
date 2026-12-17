import { describe, expect, test } from "bun:test";
import { syntheticSnapshot } from "@aa/controls/testing";
import { RfiId, type RuleSettingValues } from "@aa/core";
import { openStore, RFIS_TABLE } from "@aa/store";
import { newSession, tempDataRoot, unwrap } from "@aa/store/testing";
import { loadRuleInput } from "#src/load.ts";
import { RULES } from "#src/rules/index.ts";
import { runTask } from "#src/run.ts";
import { loadSettings, saveSettings, settingsInput } from "#src/settings.ts";

/** Synthetic settings only (guardrail 6). */

const RELEASE = syntheticSnapshot("2000.06", [{ ismId: "ISM-0001" }, { ismId: "ISM-0002" }]);
const COVERAGE = { release: RELEASE, classification: "OS" as const };

const SETTINGS: RuleSettingValues = {
  assessmentDate: "2026-11-30",
  expectedDocuments: [{ documentId: "SSP-001", title: "System security plan" }],
  scope: ["ISM-0002"],
  interviews: [{ role: "System owner", question: "Who approves?", ismIds: [], bring: [] }],
  houseStyle: { templates: { "Not applicable": "N/A: {reason}." } },
  justifications: [{ ismId: "ISM-0001", outcome: "Not applicable", values: { reason: "none" } }],
};

async function openTestStore() {
  return unwrap(await openStore(await tempDataRoot(), await newSession()));
}

describe("rule settings", () => {
  test("are stored once and written over in place; none stored reads as null", async () => {
    const store = await openTestStore();
    expect(unwrap(await loadSettings(store))).toBeNull();
    const first = unwrap(await saveSettings(store, SETTINGS));
    const second = unwrap(await saveSettings(store, { assessmentDate: "2026-12-01" }));
    expect(second.id).toBe(first.id);
    expect(unwrap(await loadSettings(store))).toEqual({
      id: first.id,
      assessmentDate: "2026-12-01",
    });
    unwrap(await store.close());
  });

  test("with nothing set, every rule that needs a setting is skipped, and the run still ends", async () => {
    const input = { documents: [], ...settingsInput(null, [], {}) };
    const run = unwrap(await runTask(RULES, input));
    expect(run.engineRecord.rows.flatMap((row) => row.skippedFor ?? [])).toEqual([
      "documentSet",
      "coverage",
      "rfiLog",
      "interviews",
      "justifications",
    ]);
  });

  test("each stored setting reaches the input of the rule that needs it", async () => {
    const store = await openTestStore();
    unwrap(await saveSettings(store, SETTINGS));
    const rfi = { id: RfiId.generate(), ismIds: [], question: "Q?", status: "open" as const };
    unwrap(await store.insert(RFIS_TABLE, { ...rfi, raisedAt: "2026-11-01" }));
    const input = unwrap(await loadRuleInput(store, { coverage: COVERAGE, asOf: "2026-12-02" }));
    expect(input.documentSet).toEqual({
      assessmentDate: "2026-11-30",
      expectedDocuments: SETTINGS.expectedDocuments ?? [],
    });
    expect(input.coverage).toEqual({ ...COVERAGE, scope: ["ISM-0002"] });
    expect(input.rfiLog?.asOf).toBe("2026-12-02");
    expect(input.rfiLog?.rfis.map((r) => r.question)).toEqual(["Q?"]);
    expect(input.interviews).toEqual(SETTINGS.interviews);
    expect(input.justifications).toEqual({
      requests: SETTINGS.justifications ?? [],
      houseStyle: SETTINGS.houseStyle,
    });
    const run = unwrap(await runTask(RULES, input));
    expect(run.engineRecord.rows.every((row) => row.status === "done")).toBe(true);
    unwrap(await store.close());
  });

  test("a date with no expected-documents list is not enough for the document set check", () => {
    expect(settingsInput({ assessmentDate: "2026-11-30" }, [], {}).documentSet).toBeUndefined();
  });
});
